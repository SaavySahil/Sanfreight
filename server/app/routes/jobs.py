from datetime import datetime
from flask import Blueprint, request, jsonify
from sqlalchemy import or_
from ..extensions import db
from ..models.job import Job
from ..models.extra import Revision
from ..utils.auth_middleware import token_required
from ..utils.revalidate import notify_website
from ..utils.helpers import (err, check_len, parse_dt, record_audit,
                             snapshot_revision, bulk_ids, parse_focal)
import json

jobs_bp = Blueprint('jobs', __name__)
CAPS = {'title':200,'department':100,'location':255,'description':100000,'requirements':100000,
        'meta_title':200,'meta_description':500,'og_image':500,'image_alt':255,'slug':500}
FIELDS = ['title','department','location','type','description','requirements','is_active',
          'meta_title','meta_description','og_image','image_alt']

def _validate(data, partial=False):
    if not isinstance(data, dict): return 'JSON body required'
    m = check_len(data, CAPS)
    if m: return m
    if not partial or 'title' in data:
        if not str(data.get('title') or '').strip(): return 'Title is required'
    if not partial or 'description' in data:
        if not str(data.get('description') or '').strip(): return 'Description is required'
    if 'type' in data and data['type'] not in ('full-time','part-time','contract'):
        return 'Type must be full-time, part-time or contract'
    if 'status' in data and data['status'] not in ('active','inactive','scheduled','draft','published'):
        return 'Invalid status'
    if data.get('scheduled_at') and parse_dt(data['scheduled_at']) == 'invalid':
        return 'scheduled_at must be an ISO date/time'
    return None

def _apply(job, data):
    for f in FIELDS:
        if f in data: setattr(job, f, data[f].strip() if f=='title' and isinstance(data[f],str) else data[f])
    if 'status' in data:
        job.is_active = data['status'] in ('active','scheduled','published')
    if 'scheduled_at' in data:
        job.scheduled_at = parse_dt(data['scheduled_at']) if data['scheduled_at'] else None

def _visible(q):
    now = datetime.utcnow()
    return q.filter(Job.is_active.is_(True), Job.deleted_at.is_(None),
                    or_(Job.scheduled_at.is_(None), Job.scheduled_at <= now))

@jobs_bp.route('/jobs', methods=['GET'])
def get_jobs():
    return jsonify([j.to_dict() for j in _visible(Job.query).order_by(Job.created_at.desc()).all()])

@jobs_bp.route('/jobs/<slug>', methods=['GET'])
def get_job(slug):
    return jsonify(_visible(Job.query.filter_by(slug=slug)).first_or_404().to_dict())

@jobs_bp.route('/admin/jobs', methods=['GET'])
@token_required
def admin_list_jobs(current_user):
    q = Job.query
    q = q.filter(Job.deleted_at.isnot(None)) if request.args.get('trashed') in ('1','true','yes') else q.filter(Job.deleted_at.is_(None))
    return jsonify([j.to_dict() for j in q.order_by(Job.created_at.desc()).all()])

@jobs_bp.route('/admin/jobs/bulk', methods=['POST'])
@token_required
def bulk_jobs(current_user):
    data = request.get_json(silent=True) or {}
    ids, m = bulk_ids(data)
    if m: return err(m)
    action = data.get('action')
    if action not in ('publish', 'unpublish', 'trash', 'restore', 'delete'):
        return err('action must be publish, unpublish, trash, restore or delete')
    records = Job.query.filter(Job.id.in_(ids)).all()
    for j in records:
        if action == 'publish':
            j.deleted_at = None; j.is_active = True
        elif action == 'unpublish':
            j.is_active = False; j.scheduled_at = None
        elif action == 'trash':
            if not j.deleted_at: j.deleted_at = datetime.utcnow()
        elif action == 'restore':
            j.deleted_at = None
        elif action == 'delete':
            Revision.query.filter_by(entity_type='job', entity_id=j.id).delete()
            db.session.delete(j)
    record_audit(current_user, f'job.bulk_{action}', 'job', None,
                 f'{len(records)} of {len(ids)}')
    db.session.commit()
    notify_website(['cms-jobs'])
    return jsonify({'action': action, 'requested': len(ids),
                    'updated': 0 if action == 'delete' else len(records),
                    'deleted': len(records) if action == 'delete' else 0,
                    'not_found': len(ids) - len(records)})

@jobs_bp.route('/admin/jobs/<job_id>', methods=['GET'])
@token_required
def admin_get_job(current_user, job_id):
    return jsonify(Job.query.get_or_404(job_id).to_dict())

@jobs_bp.route('/admin/jobs', methods=['POST'])
@token_required
def admin_create_job(current_user):
    data = request.get_json(silent=True) or {}
    m = _validate(data)
    if m: return err(m)
    job = Job(title=data['title'].strip(), department=data.get('department'), location=data.get('location'),
              type=data.get('type','full-time'), description=data.get('description'),
              requirements=data.get('requirements'), is_active=data.get('is_active', True),
              meta_title=data.get('meta_title'), meta_description=data.get('meta_description'),
              og_image=data.get('og_image'), image_alt=data.get('image_alt'))
    if data.get('slug'):
        if Job.query.filter_by(slug=data['slug']).first(): return err('Slug already exists', 409)
        job.slug = data['slug']
    _apply(job, {k:v for k,v in data.items() if k in ('status','scheduled_at')})
    focal_json, focal_present, m = parse_focal(data)
    if m: return err(m)
    if focal_present: job.image_focal = focal_json
    db.session.add(job); db.session.flush()
    record_audit(current_user, 'job.create', 'job', job.id, job.title)
    db.session.commit()
    notify_website(['cms-jobs', f'cms-job-{job.slug}'])
    return jsonify(job.to_dict()), 201

@jobs_bp.route('/admin/jobs/<job_id>', methods=['PUT','PATCH'])
@token_required
def admin_update_job(current_user, job_id):
    job = Job.query.get_or_404(job_id)
    data = request.get_json(silent=True) or {}
    m = _validate(data, partial=True)
    if m: return err(m)
    if data.get('slug') and data['slug'] != job.slug and Job.query.filter_by(slug=data['slug']).first():
        return err('Slug already exists', 409)
    focal_json, focal_present, m = parse_focal(data)
    if m: return err(m)
    snapshot_revision(current_user, 'job', job.id, job.to_dict())
    _apply(job, data)
    if focal_present: job.image_focal = focal_json
    if data.get('slug'): job.slug = data['slug']
    record_audit(current_user, 'job.update', 'job', job.id, job.title)
    db.session.commit()
    notify_website(['cms-jobs', f'cms-job-{job.slug}'])
    return jsonify(job.to_dict())

@jobs_bp.route('/admin/jobs/<job_id>', methods=['DELETE'])
@token_required
def admin_delete_job(current_user, job_id):
    job = Job.query.get_or_404(job_id)
    if not job.deleted_at:
        job.deleted_at = datetime.utcnow()
        record_audit(current_user, 'job.delete', 'job', job.id, job.title)
        db.session.commit()
    notify_website(['cms-jobs', f'cms-job-{job.slug}'])
    return jsonify({'message': 'Job moved to trash', 'id': job.id, 'deleted_at': job.deleted_at.isoformat()})

@jobs_bp.route('/admin/jobs/<job_id>/restore', methods=['POST'])
@token_required
def admin_restore_job(current_user, job_id):
    job = Job.query.get_or_404(job_id); job.deleted_at = None
    record_audit(current_user, 'job.restore', 'job', job.id, job.title); db.session.commit()
    notify_website(['cms-jobs', f'cms-job-{job.slug}'])
    return jsonify(job.to_dict())

@jobs_bp.route('/admin/jobs/<job_id>/permanent', methods=['DELETE'])
@token_required
def admin_permanent_delete_job(current_user, job_id):
    job = Job.query.get_or_404(job_id); slug, title = job.slug, job.title
    Revision.query.filter_by(entity_type='job', entity_id=job.id).delete()
    record_audit(current_user, 'job.delete_permanent', 'job', job.id, title)
    db.session.delete(job); db.session.commit()
    notify_website(['cms-jobs', f'cms-job-{slug}'])
    return jsonify({'message': 'Job permanently deleted'})

@jobs_bp.route('/admin/jobs/<job_id>/revisions', methods=['GET'])
@token_required
def admin_job_revisions(current_user, job_id):
    Job.query.get_or_404(job_id)
    revs = Revision.query.filter_by(entity_type='job', entity_id=job_id).order_by(Revision.created_at.desc()).all()
    return jsonify([r.to_dict() for r in revs])

@jobs_bp.route('/admin/jobs/<job_id>/revisions/<rev_id>/restore', methods=['POST'])
@token_required
def admin_job_revision_restore(current_user, job_id, rev_id):
    job = Job.query.get_or_404(job_id)
    rev = Revision.query.filter_by(id=rev_id, entity_type='job', entity_id=job_id).first_or_404()
    snap = json.loads(rev.snapshot or '{}')
    snapshot_revision(current_user, 'job', job.id, job.to_dict())
    for f in FIELDS:
        if f in snap: setattr(job, f, snap[f])
    if 'scheduled_at' in snap: job.scheduled_at = parse_dt(snap['scheduled_at']) if snap['scheduled_at'] else None
    record_audit(current_user, 'job.revision_restore', 'job', job.id, rev_id); db.session.commit()
    notify_website(['cms-jobs', f'cms-job-{job.slug}'])
    return jsonify(job.to_dict())
