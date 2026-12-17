from flask import Blueprint, request, jsonify, current_app
from ..models.admin import AdminUser
from ..extensions import db
from ..utils.auth_middleware import token_required, admin_required, make_token
from ..utils.helpers import (err, rate_check, rate_record, rate_clear, rate_limited,
                             client_ip, record_audit)
from ..utils import totp as totp_util
from ..utils.signing import make_signed_token, read_signed_token
from ..utils import mailer

auth_bp = Blueprint('auth', __name__)


def _bump(user):
    user.token_version = int(getattr(user, 'token_version', 0) or 0) + 1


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
    if getattr(user, 'totp_enabled', False):
        code = data.get('totp_code') or data.get('code') or data.get('otp')
        if not code:
            return jsonify({'error': '2fa_required',
                            'message': 'Two-factor code required'}), 401
        if not totp_util.verify(user.totp_secret, code):
            rate_record(key, 900)  # same lockout bucket as password failures
            if rate_check(key, 5, 900):
                return err('Too many failed login attempts. Try again in 15 minutes.', 429)
            return jsonify({'error': '2fa_required',
                            'message': 'Invalid two-factor code'}), 401
    rate_clear(key)
    token = make_token(user)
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
    _bump(current_user)  # revoke every other session
    record_audit(current_user, 'auth.change_password', 'user', current_user.id)
    db.session.commit()
    # Fresh token so THIS session survives the revocation.
    return jsonify({'message': 'Password changed successfully', 'token': make_token(current_user)})


# ---- 2FA (TOTP) ----
@auth_bp.route('/2fa/setup', methods=['POST'])
@token_required
def twofa_setup(current_user):
    if getattr(current_user, 'totp_enabled', False):
        return err('Two-factor authentication is already enabled. Disable it first.', 400)
    secret = totp_util.generate_secret()
    current_user.totp_secret = secret
    record_audit(current_user, 'auth.2fa_setup', 'user', current_user.id)
    db.session.commit()
    return jsonify({'secret': secret,
                    'otpauth_uri': totp_util.otpauth_uri(secret, current_user.email)})


@auth_bp.route('/2fa/enable', methods=['POST'])
@token_required
def twofa_enable(current_user):
    data = request.get_json(silent=True) or {}
    if getattr(current_user, 'totp_enabled', False):
        return err('Two-factor authentication is already enabled', 400)
    if not current_user.totp_secret:
        return err('Run 2FA setup first', 400)
    key = f"2fa:{client_ip()}:{current_user.id}"
    if rate_check(key, 5, 900):
        return err('Too many attempts. Try again in 15 minutes.', 429)
    if not totp_util.verify(current_user.totp_secret, data.get('code')):
        rate_record(key, 900)
        return err('Invalid two-factor code', 401)
    rate_clear(key)
    current_user.totp_enabled = True
    record_audit(current_user, 'auth.2fa_enable', 'user', current_user.id)
    db.session.commit()
    return jsonify({'message': 'Two-factor authentication enabled', 'totp_enabled': True})


@auth_bp.route('/2fa/disable', methods=['POST'])
@token_required
def twofa_disable(current_user):
    data = request.get_json(silent=True) or {}
    if not getattr(current_user, 'totp_enabled', False):
        return err('Two-factor authentication is not enabled', 400)
    key = f"2fa:{client_ip()}:{current_user.id}"
    if rate_check(key, 5, 900):
        return err('Too many attempts. Try again in 15 minutes.', 429)
    if not current_user.check_password(data.get('password') or ''):
        rate_record(key, 900)
        return err('Password is incorrect', 401)
    if not totp_util.verify(current_user.totp_secret, data.get('code')):
        rate_record(key, 900)
        return err('Invalid two-factor code', 401)
    rate_clear(key)
    current_user.totp_enabled = False
    current_user.totp_secret = None
    _bump(current_user)
    record_audit(current_user, 'auth.2fa_disable', 'user', current_user.id)
    db.session.commit()
    return jsonify({'message': 'Two-factor authentication disabled', 'totp_enabled': False,
                    'token': make_token(current_user)})


# ---- Forgot / reset password ----
_GENERIC = {'message': 'If an account exists for that email, a reset link has been sent.'}


@auth_bp.route('/forgot-password', methods=['POST'])
def forgot_password():
    data = request.get_json(silent=True) or {}
    email = str(data.get('email') or '').strip().lower()
    # Always the same 200: no account enumeration, even when rate limited.
    if rate_limited(f"forgot:{client_ip()}:{email}", 5, 3600):
        return jsonify(_GENERIC), 200
    user = AdminUser.query.filter(db.func.lower(AdminUser.email) == email).first() if email else None
    if user and getattr(user, 'is_active', True) is not False:
        # Stateless signed token bound to token_version: using it bumps
        # token_version, which makes the same token unusable a second time.
        token = make_signed_token(
            {'uid': user.id, 'tv': int(getattr(user, 'token_version', 0) or 0),
             'purpose': 'password-reset'}, 3600)
        base = mailer.admin_base_url(request.host_url)
        link = f'{base}/reset-password?token={token}'
        if mailer.smtp_configured():
            mailer.send_mail_async(
                user.email, 'Sanfreight CMS password reset',
                f'A password reset was requested for your Sanfreight CMS account.\n\n'
                f'Reset it within 1 hour: {link}\n\n'
                f'If you did not request this, ignore this email.')
        else:
            # No usable token is stored or logged; reset stays inert until
            # SMTP is configured.
            current_app.logger.warning(
                'Password reset requested for %s but SMTP is not configured', email)
        record_audit(user, 'auth.forgot_password', 'user', user.id); db.session.commit()
    return jsonify(_GENERIC), 200


@auth_bp.route('/reset-password', methods=['POST'])
def reset_password():
    data = request.get_json(silent=True) or {}
    new = data.get('new_password') or data.get('password') or ''
    payload = read_signed_token(data.get('token'))
    if not payload or payload.get('purpose') != 'password-reset':
        return err('Reset link is invalid or has expired', 400)
    user = AdminUser.query.get(payload.get('uid'))
    if not user or getattr(user, 'is_active', True) is False:
        return err('Reset link is invalid or has expired', 400)
    if int(payload.get('tv', -1)) != int(getattr(user, 'token_version', 0) or 0):
        return err('Reset link is invalid or has expired', 400)  # already used / superseded
    if len(new) < 10:
        return err('New password must be at least 10 characters')
    user.set_password(new)
    _bump(user)
    record_audit(user, 'auth.reset_password', 'user', user.id)
    db.session.commit()
    return jsonify({'message': 'Password reset successfully', 'token': make_token(user)})


@auth_bp.route('/db-status', methods=['GET'])
@admin_required
def db_status(current_user):
    info = {}
    try:
        db.session.execute(db.text('SELECT 1')); info['db_connection'] = 'ok'
    except Exception:
        info['db_connection'] = 'error'
    try: info['admin_users'] = AdminUser.query.count()
    except Exception: info['admin_users'] = 'error'
    return jsonify(info)
