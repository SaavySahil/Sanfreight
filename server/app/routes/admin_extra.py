import os
from datetime import datetime, timedelta
from flask import Blueprint, request, jsonify, current_app
from sqlalchemy import or_, func
from ..extensions import db
from ..models.admin import AdminUser
from ..models.article import Article
from ..models.job import Job
from ..models.application import JobApplication
from ..models.extra import Enquiry, AuditLog, PageView
from ..utils.auth_middleware import token_required, admin_required
from ..utils.helpers import (err, valid_email, check_len, rate_limited, client_ip,
                             honeypot_hit, record_audit, send_alert_email)

extra_bp = Blueprint('extra', __name__)

# ---- Enquiries ----
@extra_bp.route('/enquiries', methods=['POST'])
def submit_enquiry():
    j = request.get_json(silent=True) or {}
    def g(k): return str(request.form.get(k, j.get(k, '')) or '').strip()
    if honeypot_hit(j): return err('Submission rejected')
    if rate_limited(f"enquiry:{client_ip()}", 10, 3600):
        return err('Too many submissions. Please try again later.', 429)
    data = {k: g(k) for k in ('name','email','phone','company','subject','message')}
    data['email'] = data['email'].lower()
    if not data['name']: return err('Name is required')
    if not valid_email(data['email']): return err('Please enter a valid email address')
    if not data['message']: return err('Message is required')
    m = check_len(data, {'name':255,'email':254,'phone':50,'company':255,'subject':255,'message':5000})
    if m: return err(m)
    e = Enquiry(name=data['name'], email=data['email'], phone=data['phone'] or None,
                company=data['company'] or None, subject=data['subject'] or None, message=data['message'])
    db.session.add(e); db.session.commit()
    send_alert_email(f"New enquiry: {data['subject'] or data['name']}",
                     f"{data['name']} ({data['email']}) {data['phone']}\n{data['company']}\n\n{data['message']}")
    return jsonify({'message': 'Enquiry submitted successfully', 'id': e.id}), 201

@extra_bp.route('/admin/enquiries', methods=['GET'])
@token_required
def admin_list_enquiries(current_user):
    q = Enquiry.query
    search = (request.args.get('q') or '').strip()
    if search:
        like = f'%{search}%'
        q = q.filter(or_(Enquiry.name.ilike(like), Enquiry.email.ilike(like),
                         Enquiry.company.ilike(like), Enquiry.subject.ilike(like), Enquiry.message.ilike(like)))
    if request.args.get('status'): q = q.filter_by(status=request.args['status'])
    return jsonify([e.to_dict() for e in q.order_by(Enquiry.created_at.desc()).all()])

@extra_bp.route('/admin/enquiries/<enquiry_id>', methods=['GET'])
@token_required
def admin_get_enquiry(current_user, enquiry_id):
    return jsonify(Enquiry.query.get_or_404(enquiry_id).to_dict())

@extra_bp.route('/admin/enquiries/<enquiry_id>', methods=['PATCH','PUT'])
@token_required
def admin_update_enquiry(current_user, enquiry_id):
    e = Enquiry.query.get_or_404(enquiry_id)
    data = request.get_json(silent=True) or {}
    if 'status' in data:
        if data['status'] not in ('new','read','replied'): return err('Status must be new, read or replied')
        e.status = data['status']
    record_audit(current_user, 'enquiry.update', 'enquiry', e.id, e.status); db.session.commit()
    return jsonify(e.to_dict())

@extra_bp.route('/admin/enquiries/<enquiry_id>', methods=['DELETE'])
@token_required
def admin_delete_enquiry(current_user, enquiry_id):
    e = Enquiry.query.get_or_404(enquiry_id)
    record_audit(current_user, 'enquiry.delete', 'enquiry', e.id, e.email)
    db.session.delete(e); db.session.commit()
    return jsonify({'message': 'Deleted'})

# ---- Media ----
def _media_dirs():
    root = current_app.config['UPLOAD_FOLDER']
    return {'images': os.path.join(root,'images'), 'resumes': os.path.join(root,'resumes'), '': root}

@extra_bp.route('/admin/media', methods=['GET'])
@token_required
def admin_list_media(current_user):
    items = []
    for folder, path in _media_dirs().items():
        if not os.path.isdir(path): continue
        for name in os.listdir(path):
            fp = os.path.join(path, name)
            if not os.path.isfile(fp): continue
            st = os.stat(fp)
            rel = f'{folder}/{name}' if folder else name
            items.append({'name': name, 'filename': name, 'folder': folder or None, 'path': rel,
                          'url': f"{request.host_url.rstrip('/')}/api/uploads/{rel}",
                          'size': st.st_size,
                          'modified': datetime.utcfromtimestamp(st.st_mtime).isoformat()})
    items.sort(key=lambda x: x['modified'], reverse=True)
    return jsonify(items)

@extra_bp.route('/admin/media/<path:filename>', methods=['DELETE'])
@token_required
def admin_delete_media(current_user, filename):
    # Path-safe: only a bare filename inside a known upload folder
    parts = [p for p in filename.replace('\\','/').split('/') if p not in ('','.', '..')]
    if not parts or len(parts) > 2: return err('Invalid filename')
    name = os.path.basename(parts[-1])
    folder = parts[0] if len(parts) == 2 else (request.args.get('folder') or '')
    dirs = _media_dirs()
    candidates = [dirs[folder]] if folder in ('images','resumes') else list(dirs.values())
    root = os.path.realpath(current_app.config['UPLOAD_FOLDER'])
    for d in candidates:
        fp = os.path.realpath(os.path.join(d, name))
        if fp.startswith(root + os.sep) and os.path.isfile(fp):
            os.remove(fp)
            record_audit(current_user, 'media.delete', 'media', name); db.session.commit()
            return jsonify({'message': 'Deleted', 'filename': name})
    return err('File not found', 404)

# ---- Users (admin only) ----
def _admin_count():
    return AdminUser.query.filter(AdminUser.role == 'admin', AdminUser.is_active.is_(True)).count()

@extra_bp.route('/admin/users', methods=['GET'])
@admin_required
def admin_list_users(current_user):
    return jsonify([u.to_dict() for u in AdminUser.query.order_by(AdminUser.created_at.asc()).all()])

@extra_bp.route('/admin/users', methods=['POST'])
@admin_required
def admin_create_user(current_user):
    data = request.get_json(silent=True) or {}
    email = str(data.get('email') or '').strip().lower()
    password = data.get('password') or ''
    role = data.get('role') or 'editor'
    if not valid_email(email): return err('Please enter a valid email address')
    if len(password) < 10: return err('Password must be at least 10 characters')
    if role not in ('admin','editor'): return err('Role must be admin or editor')
    m = check_len(data, {'name':255})
    if m: return err(m)
    if AdminUser.query.filter(func.lower(AdminUser.email) == email).first():
        return err('A user with this email already exists', 409)
    u = AdminUser(email=email, name=(data.get('name') or '').strip() or None, role=role,
                  is_active=data.get('is_active', True))
    u.set_password(password)
    db.session.add(u); db.session.flush()
    record_audit(current_user, 'user.create', 'user', u.id, f'{email} ({role})'); db.session.commit()
    return jsonify(u.to_dict()), 201

@extra_bp.route('/admin/users/<user_id>', methods=['PATCH','PUT'])
@admin_required
def admin_update_user(current_user, user_id):
    u = AdminUser.query.get_or_404(user_id)
    data = request.get_json(silent=True) or {}
    if 'role' in data and data['role'] not in ('admin','editor'): return err('Role must be admin or editor')
    demoting = ('role' in data and data['role'] != 'admin' and (u.role or 'admin') == 'admin')
    deactivating = (data.get('is_active') is False and u.is_active is not False)
    if (demoting or deactivating) and (u.role or 'admin') == 'admin' and _admin_count() <= 1:
        return err('Cannot remove the last admin')
    if deactivating and u.id == current_user.id:
        return err('You cannot deactivate your own account')
    if 'email' in data:
        email = str(data['email'] or '').strip().lower()
        if not valid_email(email): return err('Please enter a valid email address')
        other = AdminUser.query.filter(func.lower(AdminUser.email) == email, AdminUser.id != u.id).first()
        if other: return err('A user with this email already exists', 409)
        u.email = email
    if 'name' in data: u.name = (data['name'] or '').strip() or None
    if 'role' in data: u.role = data['role']
    if 'is_active' in data: u.is_active = bool(data['is_active'])
    if data.get('password'):
        if len(data['password']) < 10: return err('Password must be at least 10 characters')
        u.set_password(data['password'])
    record_audit(current_user, 'user.update', 'user', u.id, u.email); db.session.commit()
    return jsonify(u.to_dict())

@extra_bp.route('/admin/users/<user_id>', methods=['DELETE'])
@admin_required
def admin_delete_user(current_user, user_id):
    u = AdminUser.query.get_or_404(user_id)
    if u.id == current_user.id: return err('You cannot delete your own account')
    if (u.role or 'admin') == 'admin' and _admin_count() <= 1:
        return err('Cannot delete the last admin')
    record_audit(current_user, 'user.delete', 'user', u.id, u.email)
    db.session.delete(u); db.session.commit()
    return jsonify({'message': 'Deleted'})

# ---- Audit log (admin only) ----
@extra_bp.route('/admin/audit-log', methods=['GET'])
@admin_required
def admin_audit_log(current_user):
    try: limit = min(int(request.args.get('limit', 100)), 500)
    except Exception: limit = 100
    q = AuditLog.query
    if request.args.get('action'): q = q.filter_by(action=request.args['action'])
    rows = q.order_by(AuditLog.created_at.desc()).limit(limit).all()
    return jsonify([r.to_dict() for r in rows])

# ---- Analytics ----
@extra_bp.route('/track', methods=['POST'])
def track():
    if rate_limited(f"track:{client_ip()}", 300, 600):
        return jsonify({'ok': True}), 202
    data = request.get_json(silent=True) or {}
    path = str(data.get('path') or '').strip()
    if not path or len(path) > 500: return err('path is required (max 500 characters)')
    if not path.startswith('/'): path = '/' + path
    db.session.add(PageView(path=path, referrer=(str(data.get('referrer') or '')[:500] or None)))
    db.session.commit()
    return jsonify({'ok': True}), 201

# ---- Dashboard stats ----
@extra_bp.route('/admin/stats', methods=['GET'])
@extra_bp.route('/admin/dashboard', methods=['GET'])
@token_required
def admin_stats(current_user):
    now = datetime.utcnow()
    live_article = Article.query.filter(Article.deleted_at.is_(None))
    published = live_article.filter(Article.is_published.is_(True),
        or_(Article.scheduled_at.is_(None), Article.scheduled_at <= now)).count()
    scheduled = live_article.filter(Article.is_published.is_(True), Article.scheduled_at > now).count()
    drafts = live_article.filter(Article.is_published.is_(False)).count()
    live_job = Job.query.filter(Job.deleted_at.is_(None))
    active_jobs = live_job.filter(Job.is_active.is_(True),
        or_(Job.scheduled_at.is_(None), Job.scheduled_at <= now)).count()
    top = (db.session.query(PageView.path, func.count(PageView.id).label('views'))
           .group_by(PageView.path).order_by(func.count(PageView.id).desc()).limit(10).all())
    recent = AuditLog.query.order_by(AuditLog.created_at.desc()).limit(10).all()
    return jsonify({
        'articles': {'total': live_article.count(), 'published': published, 'drafts': drafts,
                     'scheduled': scheduled,
                     'trashed': Article.query.filter(Article.deleted_at.isnot(None)).count()},
        'jobs': {'total': live_job.count(), 'active': active_jobs,
                 'inactive': live_job.filter(Job.is_active.is_(False)).count(),
                 'trashed': Job.query.filter(Job.deleted_at.isnot(None)).count()},
        'applications': {'total': JobApplication.query.count(),
                         'new': JobApplication.query.filter_by(status='new').count()},
        'enquiries': {'total': Enquiry.query.count(),
                      'new': Enquiry.query.filter_by(status='new').count()},
        # flat aliases for simple dashboards
        'drafts': drafts, 'published': published, 'scheduled': scheduled,
        'active_jobs': active_jobs,
        'new_applications': JobApplication.query.filter_by(status='new').count(),
        'new_enquiries': Enquiry.query.filter_by(status='new').count(),
        'total_views': PageView.query.count(),
        'views_last_7_days': PageView.query.filter(PageView.created_at >= now - timedelta(days=7)).count(),
        'top_paths': [{'path': p, 'views': v} for p, v in top],
        'recent_activity': [r.to_dict() for r in recent],
    })
