import re, os, json, time, threading, smtplib
from email.message import EmailMessage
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
    """SMTP via env if configured, else log only. Fire-and-forget thread."""
    host = os.environ.get('SMTP_HOST', '').strip()
    to = (os.environ.get('APPLICATION_ALERT_EMAIL') or os.environ.get('ALERT_EMAIL')
          or os.environ.get('ENQUIRY_ALERT_EMAIL') or '').strip()
    if not host or not to:
        try: current_app.logger.info('Alert (SMTP not configured): %s', subject)
        except Exception: pass
        return False
    def _send():
        try:
            msg = EmailMessage()
            msg['Subject'] = subject
            msg['From'] = os.environ.get('SMTP_FROM') or os.environ.get('SMTP_USER') or 'cms@sanfreight.local'
            msg['To'] = to
            msg.set_content(body)
            port = int(os.environ.get('SMTP_PORT', '587'))
            with smtplib.SMTP(host, port, timeout=10) as s:
                if os.environ.get('SMTP_TLS', 'true').lower() != 'false':
                    s.starttls()
                if os.environ.get('SMTP_USER'):
                    s.login(os.environ['SMTP_USER'], os.environ.get('SMTP_PASSWORD', ''))
                s.send_message(msg)
        except Exception:
            pass
    threading.Thread(target=_send, daemon=True).start()
    return True
