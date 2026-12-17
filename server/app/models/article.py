import uuid
import re
import json
from datetime import datetime
from ..extensions import db


def _slugify(text):
    text = text.lower().strip()
    text = re.sub(r'[^\w\s-]', '', text)
    text = re.sub(r'[\s_-]+', '-', text)
    return text


def _focal(raw):
    try:
        d = json.loads(raw) if raw else None
        return {'x': float(d['x']), 'y': float(d['y'])} if isinstance(d, dict) else None
    except Exception:
        return None


class Article(db.Model):
    __tablename__ = 'article'

    id = db.Column(db.String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    title = db.Column(db.String(500), nullable=False)
    slug = db.Column(db.String(500), unique=True, nullable=False)
    summary = db.Column(db.Text)
    body = db.Column(db.Text)
    thumbnail = db.Column(db.String(255))
    category = db.Column(db.String(100))
    author = db.Column(db.String(255), default='Sanfreight Team')
    is_published = db.Column(db.Boolean, default=False)
    published_at = db.Column(db.DateTime, nullable=True)
    meta_title = db.Column(db.String(255))
    meta_description = db.Column(db.String(500))
    og_image = db.Column(db.String(500))
    image_alt = db.Column(db.String(255))
    image_focal = db.Column(db.Text)  # JSON {"x":0-100,"y":0-100}
    deleted_at = db.Column(db.DateTime, nullable=True)
    scheduled_at = db.Column(db.DateTime, nullable=True)
    created_at = db.Column(db.DateTime, default=datetime.utcnow)
    updated_at = db.Column(db.DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    def __init__(self, **kwargs):
        if 'slug' not in kwargs and 'title' in kwargs:
            kwargs['slug'] = self._generate_slug(kwargs['title'])
        super().__init__(**kwargs)

    @staticmethod
    def _generate_slug(title):
        base = _slugify(title)
        slug = base
        counter = 1
        while Article.query.filter_by(slug=slug).first():
            slug = f'{base}-{counter}'
            counter += 1
        return slug

    @property
    def status(self):
        if getattr(self, 'deleted_at', None): return 'trashed'
        if self.is_published and getattr(self, 'scheduled_at', None) and self.scheduled_at > datetime.utcnow():
            return 'scheduled'
        return 'published' if self.is_published else 'draft'

    def to_dict(self, full=False):
        data = {
            'id': self.id,
            'title': self.title,
            'slug': self.slug,
            'summary': self.summary,
            'thumbnail': self.thumbnail,
            'category': self.category,
            'author': self.author,
            'is_published': self.is_published,
            'published_at': self.published_at.isoformat() if self.published_at else None,
            'meta_title': self.meta_title, 'meta_description': self.meta_description,
            'og_image': self.og_image, 'image_alt': self.image_alt,
            'image_focal': _focal(self.image_focal),
            'deleted_at': self.deleted_at.isoformat() if getattr(self,'deleted_at',None) else None,
            'scheduled_at': self.scheduled_at.isoformat() if getattr(self,'scheduled_at',None) else None,
            'status': self.status,
            'created_at': self.created_at.isoformat() if self.created_at else None,
            'updated_at': self.updated_at.isoformat() if self.updated_at else None,
        }
        if full:
            data['body'] = self.body
        return data
