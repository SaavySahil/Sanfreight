import re, json, time, threading
from flask import request, jsonify, current_app
from ..extensions import db

EMAIL_RE = re.compile(r'^[^@\s]+@[^@\s]+\.[^@\s]+$')

def err(msg, code=400):
    return jsonify({'error': msg, 'message': msg}), code

def valid_email(v):
    return bool(v and len(v) <= 254 and EMAIL_RE.match(v.strip()))

def check_len(data, caps):
    """caps: {field: max}. Returns error msg or None. Only checks present str values."""
    for f, cap in caps.items():
        v = data.get(f)
        if v is not None and not isinstance(v, str):
            return f'{f} must be text'
        if isinstance(v, str) and len(v) > cap:
            return f'{f} must be at most {cap} characters'
    return None

def parse_dt(v):
    from datetime import datetime, timezone
    if not v: return None
    if isinstance(v, datetime): return v
    try:
        d = datetime.fromisoformat(str(v).replace('Z', '+00:00'))
        if d.tzinfo: d = d.astimezone(timezone.utc).replace(tzinfo=None)
        return d
    except Exception:
        return 'invalid'

# --- in-memory rate limiting (per process; fine for single-instance CMS) ---
_hits = {}
_lock = threading.Lock()

def rate_limited(key, limit, window_seconds):
    """Record a hit; return True if over limit."""
    now = time.time()
    with _lock:
        lst = [t for t in _hits.get(key, []) if now - t < window_seconds]
        lst.append(now)
        _hits[key] = lst
        return len(lst) > limit

def rate_check(key, limit, window_seconds):
    """Check without recording (for login lockout)."""
    now = time.time()
    with _lock:
        lst = [t for t in _hits.get(key, []) if now - t < window_seconds]
        _hits[key] = lst
        return len(lst) >= limit

def rate_record(key, window_seconds=900):
    now = time.time()
    with _lock:
        lst = [t for t in _hits.get(key, []) if now - t < window_seconds]
        lst.append(now); _hits[key] = lst

def rate_clear(key):
    with _lock: _hits.pop(key, None)

def client_ip():
    return (request.headers.get('X-Forwarded-For', '').split(',')[0].strip()
            or request.remote_addr or 'unknown')

def honeypot_hit(data=None):
    src = data if isinstance(data, dict) else {}
    for k in ('website_hp', 'honeypot', 'website'):
        v = src.get(k) or request.form.get(k)
        if v and str(v).strip():
            return True
    return False

def record_audit(user, action, entity_type=None, entity_id=None, detail=None):
    """Add audit row to session; caller commits. Never raises."""
    try:
        from ..models.extra import AuditLog
        db.session.add(AuditLog(
            user_id=getattr(user, 'id', None), user_email=getattr(user, 'email', None),
            action=action, entity_type=entity_type,
            entity_id=str(entity_id) if entity_id else None,
            detail=str(detail)[:500] if detail else None, ip_address=client_ip()))
    except Exception:
        pass

def snapshot_revision(user, entity_type, entity_id, data_dict):
    try:
        from ..models.extra import Revision
        db.session.add(Revision(entity_type=entity_type, entity_id=str(entity_id),
                                snapshot=json.dumps(data_dict, default=str),
                                created_by=getattr(user, 'email', None)))
    except Exception:
        pass

def send_alert_email(subject, body):
    """Alert email via utils.mailer (thread, non-blocking; log-only when
    SMTP unconfigured). Kept as the call-site name for existing routes."""
    from .mailer import send_alert
    return send_alert(subject, body)


def bulk_ids(data):
    """Validate {ids:[...]} for bulk endpoints. Returns (ids, error_msg)."""
    ids = (data or {}).get('ids')
    if not isinstance(ids, list) or not ids:
        return None, 'ids must be a non-empty list'
    if len(ids) > 500:
        return None, 'ids must contain at most 500 items'
    if not all(isinstance(i, str) and i.strip() for i in ids):
        return None, 'ids must be non-empty strings'
    return list(dict.fromkeys(ids)), None


def parse_focal(data):
    """Accept image_focal {x,y} or focal_x/focal_y (0-100).
    Returns (json_text_or_None, present_bool, error_msg)."""
    if not isinstance(data, dict):
        return None, False, None
    focal = data.get('image_focal')
    if focal is None and ('focal_x' in data or 'focal_y' in data):
        focal = {'x': data.get('focal_x'), 'y': data.get('focal_y')}
    if focal is None:
        return None, False, None
    if not isinstance(focal, dict):
        return None, True, 'image_focal must be an object with x and y'
    try:
        x, y = float(focal['x']), float(focal['y'])
    except Exception:
        return None, True, 'image_focal x and y must be numbers 0-100'
    if not (0 <= x <= 100 and 0 <= y <= 100):
        return None, True, 'image_focal x and y must be between 0 and 100'
    return json.dumps({'x': x, 'y': y}), True, None
