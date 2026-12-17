"""HMAC-SHA256 signing for short-lived links/tokens, keyed by SECRET_KEY."""
import base64
import hashlib
import hmac
import json
import time

from flask import current_app


def _key():
    return str(current_app.config['SECRET_KEY']).encode('utf-8')


def sign(message):
    return hmac.new(_key(), str(message).encode('utf-8'), hashlib.sha256).hexdigest()


def verify(message, signature):
    if not signature:
        return False
    return hmac.compare_digest(sign(message), str(signature))


def make_signed_token(payload, ttl_seconds):
    """Stateless signed token: base64url(json payload + exp) + '.' + hmac."""
    body = dict(payload)
    body['exp'] = int(time.time()) + int(ttl_seconds)
    raw = base64.urlsafe_b64encode(json.dumps(body, separators=(',', ':')).encode()).decode().rstrip('=')
    return f'{raw}.{sign(raw)}'


def read_signed_token(token):
    """Return payload dict if signature + expiry valid, else None."""
    try:
        raw, sig = str(token or '').rsplit('.', 1)
        if not verify(raw, sig):
            return None
        payload = json.loads(base64.urlsafe_b64decode(raw + '=' * (-len(raw) % 4)))
        if int(payload.get('exp', 0)) < int(time.time()):
            return None
        return payload
    except Exception:
        return None
