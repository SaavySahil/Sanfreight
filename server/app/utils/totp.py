"""RFC 6238 TOTP with stdlib only (hmac/hashlib/base64). SHA-1, 30s, 6 digits
(the authenticator-app standard). Secret is a base32 string stored in a plain
column: acceptable for this CMS, never returned after setup/enable."""
import base64
import hashlib
import hmac
import secrets
import struct
import time
from urllib.parse import quote


def generate_secret():
    return base64.b32encode(secrets.token_bytes(20)).decode().rstrip('=')


def _code_at(secret, counter):
    key = base64.b32decode(secret.upper() + '=' * (-len(secret) % 8))
    digest = hmac.new(key, struct.pack('>Q', counter), hashlib.sha1).digest()
    offset = digest[-1] & 0x0F
    value = struct.unpack('>I', digest[offset:offset + 4])[0] & 0x7FFFFFFF
    return f'{value % 1000000:06d}'


def current_code(secret, at=None):
    return _code_at(secret, int((at or time.time()) // 30))


def verify(secret, code, window=1):
    if not secret or not code:
        return False
    code = str(code).strip().replace(' ', '')
    if len(code) != 6 or not code.isdigit():
        return False
    counter = int(time.time() // 30)
    return any(hmac.compare_digest(_code_at(secret, counter + d), code)
               for d in range(-window, window + 1))


def otpauth_uri(secret, account, issuer='Sanfreight CMS'):
    return (f'otpauth://totp/{quote(issuer)}:{quote(account)}'
            f'?secret={secret}&issuer={quote(issuer)}&algorithm=SHA1&digits=6&period=30')
