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


class Job(db.Model):
    __tablename__ = 'job'

    id = db.Column(db.String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    title = db.Column(db.String(255), nullable=False)
    slug = db.Column(db.String(255), unique=True, nullable=False)
    department = db.Column(db.String(100))
    location = db.Column(db.String(255))
    type = db.Column(db.Enum('full-time', 'part-time', 'contract', name='job_type'), default='full-time')
    description = db.Column(db.Text)
    requirements = db.Column(db.Text)
    is_active = db.Column(db.Boolean, default=True)
    meta_title = db.Column(db.String(255))
    meta_description = db.Column(db.String(500))
    og_image = db.Column(db.String(500))
    image_alt = db.Column(db.String(255))
    image_focal = db.Column(db.Text)  # JSON {"x":0-100,"y":0-100}
    deleted_at = db.Column(db.DateTime, nullable=True)
    scheduled_at = db.Column(db.DateTime, nullable=True)
    created_at = db.Column(db.DateTime, default=datetime.utcnow)
    updated_at = db.Column(db.DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    applications = db.relationship('JobApplication', backref='job', lazy=True)

    def __init__(self, **kwargs):
        if 'slug' not in kwargs and 'title' in kwargs:
            kwargs['slug'] = self._generate_slug(kwargs['title'])
        super().__init__(**kwargs)

    @staticmethod
    def _generate_slug(title):
        base = _slugify(title)
        slug = base
        counter = 1
        while Job.query.filter_by(slug=slug).first():
            slug = f'{base}-{counter}'
            counter += 1
        return slug

    @property
    def status(self):
        if getattr(self, 'deleted_at', None): return 'trashed'
        if self.is_active and getattr(self, 'scheduled_at', None) and self.scheduled_at > datetime.utcnow():
            return 'scheduled'
        return 'active' if self.is_active else 'inactive'

    def to_dict(self):
        return {
            'id': self.id,
            'title': self.title,
            'slug': self.slug,
            'department': self.department,
            'location': self.location,
            'type': self.type,
            'description': self.description,
            'requirements': self.requirements,
            'is_active': self.is_active,
            'meta_title': self.meta_title, 'meta_description': self.meta_description,
            'og_image': self.og_image, 'image_alt': self.image_alt,
            'image_focal': _focal(self.image_focal),
            'deleted_at': self.deleted_at.isoformat() if getattr(self,'deleted_at',None) else None,
            'scheduled_at': self.scheduled_at.isoformat() if getattr(self,'scheduled_at',None) else None,
            'status': self.status,
            'created_at': self.created_at.isoformat() if self.created_at else None,
            'updated_at': self.updated_at.isoformat() if self.updated_at else None,
        }
