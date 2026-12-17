import uuid, json
from datetime import datetime
from ..extensions import db

class Enquiry(db.Model):
    __tablename__ = 'enquiry'
    id = db.Column(db.String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    name = db.Column(db.String(255), nullable=False)
    email = db.Column(db.String(255), nullable=False)
    phone = db.Column(db.String(50))
    company = db.Column(db.String(255))
    subject = db.Column(db.String(255))
    message = db.Column(db.Text, nullable=False)
    status = db.Column(db.String(20), default='new', nullable=False)
    created_at = db.Column(db.DateTime, default=datetime.utcnow)
    updated_at = db.Column(db.DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)
    def to_dict(self):
        return {k: (getattr(self,k).isoformat() if isinstance(getattr(self,k),datetime) else getattr(self,k))
                for k in ('id','name','email','phone','company','subject','message','status','created_at','updated_at')}

class Revision(db.Model):
    __tablename__ = 'revision'
    id = db.Column(db.String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    entity_type = db.Column(db.String(50), nullable=False, index=True)  # article|job
    entity_id = db.Column(db.String(36), nullable=False, index=True)
    snapshot = db.Column(db.Text, nullable=False)  # JSON
    created_by = db.Column(db.String(255))
    created_at = db.Column(db.DateTime, default=datetime.utcnow)
    def to_dict(self, full=True):
        d = {'id': self.id, 'entity_type': self.entity_type, 'entity_id': self.entity_id,
             'created_by': self.created_by, 'created_at': self.created_at.isoformat() if self.created_at else None}
        if full:
            try: d['snapshot'] = json.loads(self.snapshot)
            except Exception: d['snapshot'] = {}
        return d

class AuditLog(db.Model):
    __tablename__ = 'audit_log'
    id = db.Column(db.String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    user_id = db.Column(db.String(36))
    user_email = db.Column(db.String(255))
    action = db.Column(db.String(100), nullable=False, index=True)
    entity_type = db.Column(db.String(50))
    entity_id = db.Column(db.String(36))
    detail = db.Column(db.Text)
    ip_address = db.Column(db.String(100))
    created_at = db.Column(db.DateTime, default=datetime.utcnow, index=True)
    def to_dict(self):
        return {k: (getattr(self,k).isoformat() if isinstance(getattr(self,k),datetime) else getattr(self,k))
                for k in ('id','user_id','user_email','action','entity_type','entity_id','detail','ip_address','created_at')}

class PageView(db.Model):
    __tablename__ = 'page_view'
    id = db.Column(db.String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    path = db.Column(db.String(500), nullable=False, index=True)
    referrer = db.Column(db.String(500))
    created_at = db.Column(db.DateTime, default=datetime.utcnow, index=True)
    def to_dict(self):
        return {'id': self.id, 'path': self.path, 'referrer': self.referrer,
                'created_at': self.created_at.isoformat() if self.created_at else None}

