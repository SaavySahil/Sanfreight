from datetime import datetime
from flask import Blueprint, request, jsonify
from sqlalchemy import or_
from ..extensions import db
from ..models.article import Article
from ..models.extra import Revision
from ..utils.auth_middleware import token_required
from ..utils.file_handler import save_image
from ..utils.revalidate import notify_website
from ..utils.helpers import (err, check_len, parse_dt, record_audit,
                             snapshot_revision, bulk_ids, parse_focal)
import json

articles_bp = Blueprint('articles', __name__)
CAPS = {'title':200,'summary':500,'body':200000,'thumbnail':500,'category':100,'author':255,
        'meta_title':200,'meta_description':500,'og_image':500,'image_alt':255,'slug':500}
FIELDS = ['title','summary','body','thumbnail','category','author','meta_title','meta_description','og_image','image_alt']

def _validate(data, partial=False):
    if not isinstance(data, dict): return 'JSON body required'
    m = check_len(data, CAPS)
    if m: return m
    if not partial or 'title' in data:
        if not str(data.get('title') or '').strip(): return 'Title is required'
    if not partial or 'body' in data:
        if not str(data.get('body') or '').strip(): return 'Body is required'
    if 'status' in data and data['status'] not in ('draft','published','scheduled'):
        return 'Status must be draft, published or scheduled'
    for f in ('scheduled_at','published_at'):
        if data.get(f) and parse_dt(data[f]) == 'invalid': return f'{f} must be an ISO date/time'
    return None

def _apply_status(article, data):
    status = data.get('status')
    if status == 'draft':
        article.is_published = False; article.published_at = None
        if 'scheduled_at' not in data: article.scheduled_at = None
    elif status in ('published','scheduled'):
        article.is_published = True
        if not article.published_at: article.published_at = datetime.utcnow()
    elif 'is_published' in data:
        newly = data['is_published'] and not article.is_published
        article.is_published = bool(data['is_published'])
        if newly and not data.get('published_at'): article.published_at = datetime.utcnow()
        elif not data['is_published']: article.published_at = None
    if 'scheduled_at' in data:
        article.scheduled_at = parse_dt(data['scheduled_at']) if data['scheduled_at'] else None
    if 'published_at' in data and data['published_at']:
        article.published_at = parse_dt(data['published_at'])

def _visible(q):
    now = datetime.utcnow()
    return q.filter(Article.is_published.is_(True), Article.deleted_at.is_(None),
                    or_(Article.scheduled_at.is_(None), Article.scheduled_at <= now))

# PUBLIC
@articles_bp.route('/articles', methods=['GET'])
def get_articles():
    articles = _visible(Article.query).order_by(Article.published_at.desc()).all()
    return jsonify([a.to_dict() for a in articles])

@articles_bp.route('/articles/<slug>', methods=['GET'])
def get_article(slug):
    article = _visible(Article.query.filter_by(slug=slug)).first_or_404()
    return jsonify(article.to_dict(full=True))

# ADMIN
@articles_bp.route('/admin/upload', methods=['POST'])
@token_required
def admin_upload_image(current_user):
    if 'image' not in request.files: return err('No image file provided')
    focal_json, focal_present, m = parse_focal(request.form.to_dict())
    if m: return err(m)
    crop = None
    crop_keys = ('crop_x', 'crop_y', 'crop_width', 'crop_height')
    if any(request.form.get(k) not in (None, '') for k in crop_keys):
        try:
            crop = {'x': float(request.form['crop_x']), 'y': float(request.form['crop_y']),
                    'width': float(request.form['crop_width']),
                    'height': float(request.form['crop_height'])}
        except Exception:
            return err('crop_x, crop_y, crop_width, crop_height must be numbers (percent 0-100)')
        if not (0 <= crop['x'] <= 100 and 0 <= crop['y'] <= 100
                and 0 < crop['width'] <= 100 and 0 < crop['height'] <= 100):
            return err('Crop values must be percentages between 0 and 100')
    try: filename = save_image(request.files['image'], crop=crop)
    except ValueError as e: return err(str(e))
    if not filename: return err('No image file provided')
    url = f"{request.host_url.rstrip('/')}/api/uploads/images/{filename}"
    record_audit(current_user, 'media.upload', 'media', filename); db.session.commit()
    focal = json.loads(focal_json) if focal_json else None
    return jsonify({'filename': filename, 'url': url,
                    'focal': focal, 'image_focal': focal, 'cropped': bool(crop)}), 201

@articles_bp.route('/admin/articles', methods=['GET'])
@token_required
def admin_list_articles(current_user):
    q = Article.query
    if request.args.get('trashed') in ('1','true','yes'):
        q = q.filter(Article.deleted_at.isnot(None))
    else:
        q = q.filter(Article.deleted_at.is_(None))
    return jsonify([a.to_dict() for a in q.order_by(Article.created_at.desc()).all()])

@articles_bp.route('/admin/articles/bulk', methods=['POST'])
@token_required
def bulk_articles(current_user):
    data = request.get_json(silent=True) or {}
    ids, m = bulk_ids(data)
    if m: return err(m)
    action = data.get('action')
    if action not in ('publish', 'unpublish', 'trash', 'restore', 'delete'):
        return err('action must be publish, unpublish, trash, restore or delete')
    records = Article.query.filter(Article.id.in_(ids)).all()
    for a in records:
        if action == 'publish':
            a.deleted_at = None; a.is_published = True
            if not a.published_at: a.published_at = datetime.utcnow()
        elif action == 'unpublish':
            a.is_published = False; a.published_at = None; a.scheduled_at = None
        elif action == 'trash':
            if not a.deleted_at: a.deleted_at = datetime.utcnow()
        elif action == 'restore':
            a.deleted_at = None
        elif action == 'delete':
            Revision.query.filter_by(entity_type='article', entity_id=a.id).delete()
            db.session.delete(a)
    record_audit(current_user, f'article.bulk_{action}', 'article', None,
                 f'{len(records)} of {len(ids)}')
    db.session.commit()
    notify_website(['cms-articles'])
    return jsonify({'action': action, 'requested': len(ids),
                    'updated': 0 if action == 'delete' else len(records),
                    'deleted': len(records) if action == 'delete' else 0,
                    'not_found': len(ids) - len(records)})

@articles_bp.route('/admin/articles/<article_id>', methods=['GET'])
@token_required
def admin_get_article(current_user, article_id):
    return jsonify(Article.query.get_or_404(article_id).to_dict(full=True))

@articles_bp.route('/admin/articles', methods=['POST'])
@token_required
def admin_create_article(current_user):
    data = request.get_json(silent=True) or {}
    m = _validate(data)
    if m: return err(m)
    article = Article(title=data['title'].strip(), **{f: data.get(f) for f in FIELDS[1:] if f != 'author'},
                      author=data.get('author') or 'Sanfreight Team', is_published=False)
    if data.get('slug'):
        if Article.query.filter_by(slug=data['slug']).first(): return err('Slug already exists', 409)
        article.slug = data['slug']
    _apply_status(article, data)
    focal_json, focal_present, m = parse_focal(data)
    if m: return err(m)
    if focal_present: article.image_focal = focal_json
    db.session.add(article); db.session.flush()
    record_audit(current_user, 'article.create', 'article', article.id, article.title)
    db.session.commit()
    notify_website(['cms-articles', f'cms-article-{article.slug}'])
    return jsonify(article.to_dict(full=True)), 201

@articles_bp.route('/admin/articles/<article_id>', methods=['PUT','PATCH'])
@token_required
def admin_update_article(current_user, article_id):
    article = Article.query.get_or_404(article_id)
    data = request.get_json(silent=True) or {}
    m = _validate(data, partial=True)
    if m: return err(m)
    if data.get('slug') and data['slug'] != article.slug:
        if Article.query.filter_by(slug=data['slug']).first(): return err('Slug already exists', 409)
    snapshot_revision(current_user, 'article', article.id, article.to_dict(full=True))
    for f in FIELDS:
        if f in data: setattr(article, f, data[f].strip() if f=='title' and isinstance(data[f],str) else data[f])
    if data.get('slug'): article.slug = data['slug']
    focal_json, focal_present, m = parse_focal(data)
    if m: return err(m)
    if focal_present: article.image_focal = focal_json
    _apply_status(article, data)
    record_audit(current_user, 'article.update', 'article', article.id, article.title)
    db.session.commit()
    notify_website(['cms-articles', f'cms-article-{article.slug}'])
    return jsonify(article.to_dict(full=True))

@articles_bp.route('/admin/articles/<article_id>', methods=['DELETE'])
@token_required
def admin_delete_article(current_user, article_id):
    article = Article.query.get_or_404(article_id)
    if not article.deleted_at:
        article.deleted_at = datetime.utcnow()
        record_audit(current_user, 'article.delete', 'article', article.id, article.title)
        db.session.commit()
    notify_website(['cms-articles', f'cms-article-{article.slug}'])
    return jsonify({'message': 'Article moved to trash', 'id': article.id, 'deleted_at': article.deleted_at.isoformat()})

@articles_bp.route('/admin/articles/<article_id>/restore', methods=['POST'])
@token_required
def admin_restore_article(current_user, article_id):
    article = Article.query.get_or_404(article_id)
    article.deleted_at = None
    record_audit(current_user, 'article.restore', 'article', article.id, article.title)
    db.session.commit()
    notify_website(['cms-articles', f'cms-article-{article.slug}'])
    return jsonify(article.to_dict(full=True))

@articles_bp.route('/admin/articles/<article_id>/permanent', methods=['DELETE'])
@token_required
def admin_permanent_delete_article(current_user, article_id):
    article = Article.query.get_or_404(article_id)
    slug, title = article.slug, article.title
    Revision.query.filter_by(entity_type='article', entity_id=article.id).delete()
    record_audit(current_user, 'article.delete_permanent', 'article', article.id, title)
    db.session.delete(article); db.session.commit()
    notify_website(['cms-articles', f'cms-article-{slug}'])
    return jsonify({'message': 'Article permanently deleted'})

@articles_bp.route('/admin/articles/<article_id>/revisions', methods=['GET'])
@token_required
def admin_article_revisions(current_user, article_id):
    Article.query.get_or_404(article_id)
    revs = Revision.query.filter_by(entity_type='article', entity_id=article_id).order_by(Revision.created_at.desc()).all()
    return jsonify([r.to_dict() for r in revs])

@articles_bp.route('/admin/articles/<article_id>/revisions/<rev_id>/restore', methods=['POST'])
@token_required
def admin_article_revision_restore(current_user, article_id, rev_id):
    article = Article.query.get_or_404(article_id)
    rev = Revision.query.filter_by(id=rev_id, entity_type='article', entity_id=article_id).first_or_404()
    snap = json.loads(rev.snapshot or '{}')
    snapshot_revision(current_user, 'article', article.id, article.to_dict(full=True))
    for f in FIELDS + ['is_published']:
        if f in snap: setattr(article, f, snap[f])
    for f in ('scheduled_at','published_at'):
        if f in snap: setattr(article, f, parse_dt(snap[f]) if snap[f] else None)
    record_audit(current_user, 'article.revision_restore', 'article', article.id, rev_id)
    db.session.commit()
    notify_website(['cms-articles', f'cms-article-{article.slug}'])
    return jsonify(article.to_dict(full=True))
