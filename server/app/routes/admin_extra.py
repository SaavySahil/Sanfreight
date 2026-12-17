import os
from datetime import datetime, timedelta
from flask import Blueprint, request, jsonify, Response, current_app
import csv, io
from sqlalchemy import or_, func
from ..extensions import db
from ..models.admin import AdminUser
from ..models.article import Article
from ..models.job import Job
from ..models.application import JobApplication
from ..models.extra import Enquiry, AuditLog, PageView
from ..utils.auth_middleware import token_required, admin_required
from ..utils.helpers import (err, valid_email, check_len, rate_limited, client_ip,
                             honeypot_hit, record_audit, send_alert_email,
                             bulk_ids, parse_dt)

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

@extra_bp.route('/admin/enquiries/bulk', methods=['POST'])
@token_required
def bulk_enquiries(current_user):
    data = request.get_json(silent=True) or {}
    ids, m = bulk_ids(data)
    if m: return err(m)
    action = data.get('action')
    status = data.get('status')
    if action in ('new', 'read', 'replied') and not status:
        status, action = action, 'status'
    if action not in ('status', 'delete'):
        return err("action must be 'status' or 'delete'")
    if action == 'status' and status not in ('new', 'read', 'replied'):
        return err('Status must be new, read or replied')
    records = Enquiry.query.filter(Enquiry.id.in_(ids)).all()
    for e in records:
        if action == 'status':
            e.status = status
        else:
            db.session.delete(e)
    record_audit(current_user, f'enquiry.bulk_{action}', 'enquiry', None,
                 f'{len(records)} of {len(ids)}' + (f' -> {status}' if status else ''))
    db.session.commit()
    return jsonify({'action': action, 'status': status, 'requested': len(ids),
                    'updated': len(records) if action == 'status' else 0,
                    'deleted': len(records) if action == 'delete' else 0,
                    'not_found': len(ids) - len(records)})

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
    revoke = bool(data.get('password')) or deactivating or \
        ('role' in data and data['role'] != (u.role or 'admin'))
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
    if revoke:
        u.token_version = int(getattr(u, 'token_version', 0) or 0) + 1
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
def _audit_query():
    """Shared filters: ?action=&user=&from=&to=&q= (from/to ISO date or datetime)."""
    q = AuditLog.query
    if request.args.get('action'):
        q = q.filter_by(action=request.args['action'])
    if request.args.get('user'):
        u = request.args['user']
        q = q.filter(or_(AuditLog.user_email.ilike(f'%{u}%'), AuditLog.user_id == u))
    for param, is_from in (('from', True), ('to', False)):
        raw = request.args.get(param)
        if raw:
            dt = parse_dt(raw)
            if dt and dt != 'invalid':
                if not is_from and len(raw.strip()) == 10:
                    dt = dt + timedelta(days=1)  # date-only 'to' is inclusive
                    q = q.filter(AuditLog.created_at < dt)
                elif is_from:
                    q = q.filter(AuditLog.created_at >= dt)
                else:
                    q = q.filter(AuditLog.created_at <= dt)
    if request.args.get('q'):
        like = f"%{request.args['q']}%"
        q = q.filter(or_(AuditLog.action.ilike(like), AuditLog.user_email.ilike(like),
                         AuditLog.entity_type.ilike(like), AuditLog.detail.ilike(like)))
    return q.order_by(AuditLog.created_at.desc())

@extra_bp.route('/admin/audit-log', methods=['GET'])
@admin_required
def admin_audit_log(current_user):
    try: limit = min(max(int(request.args.get('limit', 100)), 1), 500)
    except Exception: limit = 100
    try: offset = max(int(request.args.get('offset', 0)), 0)
    except Exception: offset = 0
    rows = _audit_query().offset(offset).limit(limit).all()
    return jsonify([r.to_dict() for r in rows])

@extra_bp.route('/admin/audit-log/export.csv', methods=['GET'])
@admin_required
def admin_audit_export(current_user):
    rows = _audit_query().limit(10000).all()
    buf = io.StringIO(); w = csv.writer(buf)
    w.writerow(['id', 'created_at', 'user_email', 'user_id', 'action',
                'entity_type', 'entity_id', 'detail', 'ip_address'])
    for r in rows:
        w.writerow([r.id, r.created_at.isoformat() if r.created_at else '',
                    r.user_email or '', r.user_id or '', r.action,
                    r.entity_type or '', r.entity_id or '', r.detail or '',
                    r.ip_address or ''])
    record_audit(current_user, 'audit.export', 'audit_log', None, f'{len(rows)} rows')
    db.session.commit()
    return Response(buf.getvalue(), mimetype='text/csv',
                    headers={'Content-Disposition': 'attachment; filename=audit-log.csv'})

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

# ---- Analytics ----
def _analytics(days):
    today = datetime.utcnow().date()
    start = datetime(today.year, today.month, today.day) - timedelta(days=days - 1)
    rows = PageView.query.filter(PageView.created_at >= start).all()
    per_day = {(start + timedelta(days=i)).date().isoformat(): 0 for i in range(days)}
    path_counts, ref_counts = {}, {}
    for r in rows:
        if r.created_at:
            k = r.created_at.date().isoformat()
            if k in per_day:
                per_day[k] += 1
        path_counts[r.path] = path_counts.get(r.path, 0) + 1
        ref = (r.referrer or '').strip() or '(direct)'
        ref_counts[ref] = ref_counts.get(ref, 0) + 1
    daily = [{'date': d, 'views': per_day[d]} for d in sorted(per_day)]
    top_paths = [{'path': p, 'views': v} for p, v in
                 sorted(path_counts.items(), key=lambda kv: -kv[1])[:10]]
    referrers = [{'referrer': r, 'views': v} for r, v in
                 sorted(ref_counts.items(), key=lambda kv: -kv[1])[:10]]
    # Per-article: a view counts when the path's last segment is the slug
    # (covers /news/<slug>, /en/news/<slug>, /<slug>).
    slug_views = {}
    for path, v in path_counts.items():
        slug = path.rstrip('/').rsplit('/', 1)[-1]
        slug_views[slug] = slug_views.get(slug, 0) + v
    articles = []
    for a in Article.query.filter(Article.deleted_at.is_(None)).all():
        if slug_views.get(a.slug):
            articles.append({'article_id': a.id, 'title': a.title, 'slug': a.slug,
                             'path': f'/news/{a.slug}', 'views': slug_views[a.slug]})
    articles.sort(key=lambda x: -x['views'])
    total = len(rows)
    return {
        'days': days,
        'daily': daily,
        'series': daily,
        'totals': {'views': total, 'unique_paths': len(path_counts),
                   'referrers': len([r for r in ref_counts if r != '(direct)']),
                   'avg_daily_views': round(total / days, 2) if days else 0},
        'total_views': total,
        'top_paths': top_paths,
        'referrers': referrers,
        'articles': articles,
        'per_article': articles,
    }


def _days_param():
    try:
        return min(max(int(request.args.get('days', 30)), 1), 365)
    except Exception:
        return 30


@extra_bp.route('/admin/analytics', methods=['GET'])
@token_required
def admin_analytics(current_user):
    return jsonify(_analytics(_days_param()))


@extra_bp.route('/admin/analytics/export.csv', methods=['GET'])
@token_required
def admin_analytics_export(current_user):
    data = _analytics(_days_param())
    buf = io.StringIO(); w = csv.writer(buf)
    w.writerow(['date', 'views'])
    for d in data['daily']:
        w.writerow([d['date'], d['views']])
    record_audit(current_user, 'analytics.export', 'analytics', None,
                 f"{data['days']} days")
    db.session.commit()
    return Response(buf.getvalue(), mimetype='text/csv',
                    headers={'Content-Disposition': 'attachment; filename=analytics.csv'})


# ---- Calendar ----
@extra_bp.route('/admin/calendar', methods=['GET'])
@token_required
def admin_calendar(current_user):
    month = (request.args.get('month') or datetime.utcnow().strftime('%Y-%m')).strip()
    try:
        year, mon = int(month[:4]), int(month[5:7])
        start = datetime(year, mon, 1)
        end = datetime(year + (mon == 12), 1 if mon == 12 else mon + 1, 1)
    except Exception:
        return err('month must be YYYY-MM')
    items = []
    for a in Article.query.filter(Article.deleted_at.is_(None)).filter(
            or_((Article.scheduled_at >= start) & (Article.scheduled_at < end),
                (Article.published_at >= start) & (Article.published_at < end))).all():
        when = a.scheduled_at if (a.scheduled_at and start <= a.scheduled_at < end) else a.published_at
        items.append({'id': a.id, 'type': 'article', 'title': a.title, 'slug': a.slug,
                      'date': when.date().isoformat(), 'scheduled_at':
                      a.scheduled_at.isoformat() if a.scheduled_at else None,
                      'published_at': a.published_at.isoformat() if a.published_at else None,
                      'status': a.status})
    for j in Job.query.filter(Job.deleted_at.is_(None),
                              Job.scheduled_at >= start, Job.scheduled_at < end).all():
        items.append({'id': j.id, 'type': 'job', 'title': j.title, 'slug': j.slug,
                      'date': j.scheduled_at.date().isoformat(),
                      'scheduled_at': j.scheduled_at.isoformat(),
                      'published_at': None, 'status': j.status})
    items.sort(key=lambda x: (x['date'], x['type'], x['title'] or ''))
    by_date = {}
    for it in items:
        by_date.setdefault(it['date'], []).append(it)
    return jsonify({'month': f'{year:04d}-{mon:02d}', 'items': items, 'by_date': by_date,
                    'articles': [i for i in items if i['type'] == 'article'],
                    'jobs': [i for i in items if i['type'] == 'job']})
