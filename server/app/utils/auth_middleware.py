import jwt
from datetime import datetime, timedelta
from functools import wraps
from flask import request, jsonify, current_app
from ..models.admin import AdminUser


def make_token(user):
    """Fresh JWT carrying token_version as `tv`. Bumping token_version
    (password change/reset, deactivation) revokes all older tokens."""
    expiry = datetime.utcnow() + timedelta(hours=current_app.config['JWT_EXPIRY_HOURS'])
    return jwt.encode(
        {'user_id': user.id, 'email': user.email, 'role': user.role or 'admin',
         'tv': int(getattr(user, 'token_version', 0) or 0), 'exp': expiry},
        current_app.config['SECRET_KEY'], algorithm='HS256')


def decode_token(token):
    try:
        return jwt.decode(token, current_app.config['SECRET_KEY'], algorithms=['HS256'])
    except Exception:
        return None


def _err(msg, code):
    return jsonify({'error': msg, 'message': msg}), code


def _current_user():
    # Header only. Query-string tokens are NOT accepted anywhere (they leak
    # into logs/history); resume downloads use signed short links instead.
    token = None
    auth_header = request.headers.get('Authorization', '')
    if auth_header.startswith('Bearer '):
        token = auth_header[7:].strip()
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
    if int(payload.get('tv', 0) or 0) != int(getattr(user, 'token_version', 0) or 0):
        return None, _err('Session revoked. Please sign in again.', 401)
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
