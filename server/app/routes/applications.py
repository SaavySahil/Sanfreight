from flask import Blueprint, request, jsonify, send_file, Response
import os, csv, io
from sqlalchemy import or_, func
from ..extensions import db
from ..models.application import JobApplication
from ..models.job import Job
from ..utils.auth_middleware import token_required
from ..utils.file_handler import save_resume, get_resume_path
from ..utils.helpers import (err, valid_email, check_len, rate_limited, client_ip,
                             honeypot_hit, record_audit, send_alert_email, bulk_ids)
from ..utils.signing import sign, verify
import time
from datetime import datetime, timezone

applications_bp = Blueprint('applications', __name__)

def _with_dup(records):
    out = []
    for a in records:
        d = a.to_dict()
        q = JobApplication.query.filter(func.lower(JobApplication.email) == (a.email or '').lower())
        q = q.filter(JobApplication.job_id == a.job_id) if a.job_id else q.filter(JobApplication.job_title == a.job_title)
        count = q.count()
        d['duplicate_count'] = count
        d['is_duplicate'] = count > 1
        d['duplicate'] = d['is_duplicate']
        out.append(d)
    return out

@applications_bp.route('/applications', methods=['POST'])
def submit_application():
    # Accept form (existing) and JSON
    j = request.get_json(silent=True) or {}
    def g(k, default=''):
        return str(request.form.get(k, j.get(k, default)) or '').strip()
    if honeypot_hit(j):
        return err('Submission rejected', 400)
    if rate_limited(f"apply:{client_ip()}", 10, 3600):
        return err('Too many submissions. Please try again later.', 429)
    job_id = g('job_id') or None
    name, email, phone = g('name') or g('applicant_name'), g('email').lower(), g('phone')
    cover_letter = g('cover_letter') or g('cover_note')
    if not name or not email: return err('Name and email are required')
    if not valid_email(email): return err('Please enter a valid email address')
    m = check_len({'name':name,'email':email,'phone':phone,'cover_letter':cover_letter},
                  {'name':255,'email':254,'phone':20,'cover_letter':5000})
    if m: return err(m)
    job, job_title_snapshot = None, 'General Application'
    if job_id:
        job = Job.query.get(job_id)
        if job: job_title_snapshot = job.title
    resume_filename = None
    if 'resume' in request.files and request.files['resume'].filename:
        try: resume_filename = save_resume(request.files['resume'])
        except ValueError as e: return err(str(e))
    record = JobApplication(job_id=job_id if job else None, job_title=job_title_snapshot,
                            applicant_name=name, email=email, phone=phone or None,
                            cover_note=cover_letter or None, resume_path=resume_filename)
    db.session.add(record); db.session.commit()
    send_alert_email(f'New application: {job_title_snapshot}',
                     f'{name} ({email}) applied for {job_title_snapshot}.\nPhone: {phone or "-"}\n\n{cover_letter or ""}')
    return jsonify({'message': 'Application submitted successfully', 'id': record.id}), 201

@applications_bp.route('/admin/applications', methods=['GET'])
@token_required
def admin_list_applications(current_user):
    q = JobApplication.query
    search = (request.args.get('q') or request.args.get('search') or '').strip()
    if search:
        like = f'%{search}%'
        q = q.filter(or_(JobApplication.applicant_name.ilike(like), JobApplication.email.ilike(like),
                         JobApplication.phone.ilike(like), JobApplication.job_title.ilike(like),
                         JobApplication.notes.ilike(like)))
    if request.args.get('status'):
        q = q.filter_by(status=request.args['status'])
    if request.args.get('job_id'):
        q = q.filter_by(job_id=request.args['job_id'])
    return jsonify(_with_dup(q.order_by(JobApplication.applied_at.desc()).all()))

@applications_bp.route('/admin/applications/export.csv', methods=['GET'])
@token_required
def export_applications_csv(current_user):
    records = JobApplication.query.order_by(JobApplication.applied_at.desc()).all()
    buf = io.StringIO(); w = csv.writer(buf)
    w.writerow(['id','applied_at','applicant_name','email','phone','job_title','job_id','status','notes','cover_note','has_resume'])
    for a in records:
        w.writerow([a.id, a.applied_at.isoformat() if a.applied_at else '', a.applicant_name, a.email,
                    a.phone or '', a.job_title, a.job_id or '', a.status, a.notes or '', a.cover_note or '',
                    'yes' if a.resume_path else 'no'])
    record_audit(current_user, 'application.export', 'application', None, f'{len(records)} rows'); db.session.commit()
    return Response(buf.getvalue(), mimetype='text/csv',
                    headers={'Content-Disposition': 'attachment; filename=applications.csv'})

@applications_bp.route('/admin/applications/<app_id>', methods=['GET'])
@token_required
def admin_get_application(current_user, app_id):
    return jsonify(_with_dup([JobApplication.query.get_or_404(app_id)])[0])

@applications_bp.route('/admin/applications/<app_id>/resume', methods=['GET'])
@token_required
def download_resume(current_user, app_id):
    record = JobApplication.query.get_or_404(app_id)
    if not record.resume_path: return err('No resume on file', 404)
    path = get_resume_path(record.resume_path)
    if not path or not os.path.exists(path): return err('Resume file not found', 404)
    inline = request.args.get('inline') == '1'
    return send_file(path, as_attachment=not inline)

@applications_bp.route('/admin/applications/<app_id>/resume-link', methods=['POST'])
@token_required
def resume_link(current_user, app_id):
    """5-minute HMAC-signed resume URL for window.open() downloads.
    Replaces the old ?token=<JWT> query auth (JWTs must not ride in URLs)."""
    record = JobApplication.query.get_or_404(app_id)
    if not record.resume_path: return err('No resume on file', 404)
    exp = int(time.time()) + 300
    sig = sign(f'resume:{app_id}:{exp}')
    record_audit(current_user, 'application.resume_link', 'application', record.id)
    db.session.commit()
    return jsonify({'url': f'/api/applications/{app_id}/resume?sig={sig}&exp={exp}',
                    'expires_in': 300,
                    'expires_at': datetime.fromtimestamp(exp, timezone.utc).isoformat()})

@applications_bp.route('/applications/<app_id>/resume', methods=['GET'])
def download_resume_signed(app_id):
    try:
        exp = int(request.args.get('exp') or 0)
    except ValueError:
        return err('Invalid or expired link', 403)
    if exp < int(time.time()) or not verify(f'resume:{app_id}:{exp}', request.args.get('sig')):
        return err('Invalid or expired link', 403)
    record = JobApplication.query.get_or_404(app_id)
    if not record.resume_path: return err('No resume on file', 404)
    path = get_resume_path(record.resume_path)
    if not path or not os.path.exists(path): return err('Resume file not found', 404)
    inline = request.args.get('inline') == '1'
    return send_file(path, as_attachment=not inline)

@applications_bp.route('/admin/applications/bulk', methods=['POST'])
@token_required
def bulk_applications(current_user):
    data = request.get_json(silent=True) or {}
    ids, m = bulk_ids(data)
    if m: return err(m)
    action = data.get('action')
    status = data.get('status')
    if action in ('new', 'reviewed', 'shortlisted', 'rejected') and not status:
        status, action = action, 'status'
    if action not in ('status', 'delete'):
        return err("action must be 'status' or 'delete'")
    if action == 'status' and status not in ('new', 'reviewed', 'shortlisted', 'rejected'):
        return err('Invalid status')
    records = JobApplication.query.filter(JobApplication.id.in_(ids)).all()
    for r in records:
        if action == 'status':
            r.status = status
        else:
            db.session.delete(r)
    record_audit(current_user, f'application.bulk_{action}', 'application', None,
                 f'{len(records)} of {len(ids)}' + (f' -> {status}' if status else ''))
    db.session.commit()
    return jsonify({'action': action, 'status': status, 'requested': len(ids),
                    'updated': len(records) if action == 'status' else 0,
                    'deleted': len(records) if action == 'delete' else 0,
                    'not_found': len(ids) - len(records)})

@applications_bp.route('/admin/applications/<app_id>/status', methods=['PATCH'])
@token_required
def update_application_status(current_user, app_id):
    record = JobApplication.query.get_or_404(app_id)
    data = request.get_json(silent=True) or {}
    if data.get('status') not in ('new','reviewed','shortlisted','rejected'):
        return err('Invalid status')
    record.status = data['status']
    if 'notes' in data: record.notes = data['notes']
    record_audit(current_user, 'application.update', 'application', record.id, record.status)
    db.session.commit()
    return jsonify(_with_dup([record])[0])

@applications_bp.route('/admin/applications/<app_id>', methods=['PATCH','PUT'])
@token_required
def update_application(current_user, app_id):
    record = JobApplication.query.get_or_404(app_id)
    data = request.get_json(silent=True) or {}
    if 'status' in data:
        if data['status'] not in ('new','reviewed','shortlisted','rejected'): return err('Invalid status')
        record.status = data['status']
    if 'notes' in data:
        if data['notes'] is not None and len(str(data['notes'])) > 5000: return err('notes must be at most 5000 characters')
        record.notes = data['notes']
    record_audit(current_user, 'application.update', 'application', record.id)
    db.session.commit()
    return jsonify(_with_dup([record])[0])

@applications_bp.route('/admin/applications/<app_id>', methods=['DELETE'])
@token_required
def delete_application(current_user, app_id):
    record = JobApplication.query.get_or_404(app_id)
    record_audit(current_user, 'application.delete', 'application', record.id, record.email)
    db.session.delete(record); db.session.commit()
    return jsonify({'message': 'Deleted'})
