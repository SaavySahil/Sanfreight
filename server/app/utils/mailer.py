"""SMTP mailer. Env-driven, never raises, no-op (log only) when unconfigured.

Env: SMTP_HOST, SMTP_PORT (587), SMTP_USER, SMTP_PASS (or SMTP_PASSWORD),
SMTP_FROM, SMTP_TLS (true=starttls, ssl=implicit TLS, false=plain),
ALERT_EMAILS (comma list; falls back to ALERT_EMAIL / APPLICATION_ALERT_EMAIL /
ENQUIRY_ALERT_EMAIL), ADMIN_BASE_URL (for links in emails).
"""
import os
import smtplib
import threading
from email.message import EmailMessage


def _env(*names):
    for n in names:
        v = os.environ.get(n, '').strip()
        if v:
            return v
    return ''


def smtp_configured():
    return bool(_env('SMTP_HOST'))


def alert_recipients():
    raw = _env('ALERT_EMAILS', 'ALERT_EMAIL', 'APPLICATION_ALERT_EMAIL', 'ENQUIRY_ALERT_EMAIL')
    return [a.strip() for a in raw.split(',') if a.strip()]


def admin_base_url(fallback=''):
    return (_env('ADMIN_BASE_URL') or fallback or '').rstrip('/')


def send_mail(to, subject, body):
    """Send one email synchronously. Returns True/False, never raises."""
    host = _env('SMTP_HOST')
    recipients = [to] if isinstance(to, str) else list(to or [])
    recipients = [r for r in recipients if r]
    if not host or not recipients:
        return False
    try:
        msg = EmailMessage()
        msg['Subject'] = subject
        msg['From'] = _env('SMTP_FROM', 'SMTP_USER') or 'cms@sanfreight.local'
        msg['To'] = ', '.join(recipients)
        msg.set_content(body)
        port = int(_env('SMTP_PORT') or '587')
        tls = (_env('SMTP_TLS') or 'true').lower()
        cls = smtplib.SMTP_SSL if tls == 'ssl' else smtplib.SMTP
        with cls(host, port, timeout=10) as s:
            if tls not in ('false', 'ssl', '0', 'no'):
                s.starttls()
            user = _env('SMTP_USER')
            if user:
                s.login(user, _env('SMTP_PASS', 'SMTP_PASSWORD'))
            s.send_message(msg)
        return True
    except Exception:
        return False


def send_mail_async(to, subject, body):
    """Fire-and-forget thread wrapper around send_mail."""
    threading.Thread(target=send_mail, args=(to, subject, body), daemon=True).start()
    return True


def send_alert(subject, body):
    """Alert email to ALERT_EMAILS in a thread; log-only when SMTP unset."""
    recipients = alert_recipients()
    if not smtp_configured() or not recipients:
        try:
            from flask import current_app
            current_app.logger.info('Alert (SMTP not configured): %s', subject)
        except Exception:
            pass
        return False
    return send_mail_async(recipients, subject, body)
