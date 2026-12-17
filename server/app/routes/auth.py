import jwt
from datetime import datetime, timedelta
from flask import Blueprint, request, jsonify, current_app
from ..models.admin import AdminUser
from ..extensions import db
from ..utils.auth_middleware import token_required, admin_required
from ..utils.helpers import err, rate_check, rate_record, rate_clear, client_ip, record_audit

auth_bp = Blueprint('auth', __name__)

@auth_bp.route('/login', methods=['POST'])
def login():
    data = request.get_json(silent=True) or {}
    email = str(data.get('email') or '').strip().lower()
    password = data.get('password') or ''
    if not email or not password:
        return err('Email and password required')
    key = f"login:{client_ip()}:{email}"
    if rate_check(key, 5, 900):
        return err('Too many failed login attempts. Try again in 15 minutes.', 429)
    user = AdminUser.query.filter(db.func.lower(AdminUser.email) == email).first()
    if not user or getattr(user, 'is_active', True) is False or not user.check_password(password):
        rate_record(key, 900)
        if rate_check(key, 5, 900):
            return err('Too many failed login attempts. Try again in 15 minutes.', 429)
        return err('Invalid credentials', 401)
    rate_clear(key)
    expiry = datetime.utcnow() + timedelta(hours=current_app.config['JWT_EXPIRY_HOURS'])
    token = jwt.encode({'user_id': user.id, 'email': user.email, 'role': user.role or 'admin', 'exp': expiry},
                       current_app.config['SECRET_KEY'], algorithm='HS256')
    record_audit(user, 'auth.login', 'user', user.id); db.session.commit()
    return jsonify({'token': token, 'user': user.to_dict()})

@auth_bp.route('/me', methods=['GET'])
@token_required
def me(current_user):
    return jsonify({'user': current_user.to_dict()})

@auth_bp.route('/change-password', methods=['POST'])
@token_required
def change_password(current_user):
    data = request.get_json(silent=True) or {}
    current = data.get('current_password') or ''
    new = data.get('new_password') or ''
    if not current_user.check_password(current):
        return err('Current password is incorrect', 400)
    if len(new) < 10:
        return err('New password must be at least 10 characters')
    if new == current:
        return err('New password must be different from current password')
    current_user.set_password(new)
    record_audit(current_user, 'auth.change_password', 'user', current_user.id)
    db.session.commit()
    return jsonify({'message': 'Password changed successfully'})

@auth_bp.route('/db-status', methods=['GET'])
@admin_required
def db_status(current_user):
    info = {}
    try:
        db.session.execute(db.text('SELECT 1')); info['db_connection'] = 'ok'
    except Exception as e:
        info['db_connection'] = 'error'
    try: info['admin_users'] = AdminUser.query.count()
    except Exception: info['admin_users'] = 'error'
    return jsonify(info)
