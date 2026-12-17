import jwt
from functools import wraps
from flask import request, jsonify, current_app
from ..models.admin import AdminUser

def decode_token(token):
    try:
        return jwt.decode(token, current_app.config['SECRET_KEY'], algorithms=['HS256'])
    except Exception:
        return None

def _err(msg, code):
    return jsonify({'error': msg, 'message': msg}), code

def _current_user():
    token = None
    auth_header = request.headers.get('Authorization', '')
    if auth_header.startswith('Bearer '):
        token = auth_header[7:].strip()
    if not token and request.path.endswith('/resume'):
        # Query token only where needed: resume download via window.open()
        token = request.args.get('token')
    if not token:
        return None, _err('Authorization token required', 401)
    payload = decode_token(token)
    if not payload:
        return None, _err('Invalid or expired token', 401)
    user = AdminUser.query.get(payload.get('user_id'))
    if not user:
        return None, _err('User not found', 401)
    if getattr(user, 'is_active', True) is False:
        return None, _err('Account is inactive', 403)
    return user, None

def token_required(f):
    @wraps(f)
    def decorated(*args, **kwargs):
        user, error = _current_user()
        if error: return error
        return f(user, *args, **kwargs)
    return decorated

def admin_required(f):
    @wraps(f)
    def decorated(*args, **kwargs):
        user, error = _current_user()
        if error: return error
        if (getattr(user, 'role', None) or 'admin') != 'admin':
            return _err('Admin access required', 403)
        return f(user, *args, **kwargs)
    return decorated
