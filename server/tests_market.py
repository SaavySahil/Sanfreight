#!/usr/bin/env python3
"""Standalone market-parity backend tests. Temp SQLite + temp uploads only,
never the prod DB. Run: python3 tests_market.py"""
import io
import os
import sys
import tempfile
import time
from datetime import datetime, timedelta

_tmp = tempfile.mkdtemp(prefix='sf-market-test-')
os.environ['DATABASE_URL'] = f'sqlite:///{_tmp}/test.db'
os.environ['UPLOAD_FOLDER'] = f'{_tmp}/uploads'
os.environ['SECRET_KEY'] = 'test-secret-key'
os.environ['FLASK_ENV'] = 'development'
for k in list(os.environ):
    if k.startswith('SMTP_') or k in ('ALERT_EMAILS', 'ALERT_EMAIL', 'ADMIN_BASE_URL'):
        del os.environ[k]

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from app import create_app  # noqa: E402
from app.utils import totp as totp_util, mailer  # noqa: E402
from app.utils.signing import sign  # noqa: E402

app = create_app()
app.config['TESTING'] = True
app.config['PROPAGATE_EXCEPTIONS'] = False


@app.route('/api/test-boom')
def _boom():
    raise RuntimeError('boom')


c = app.test_client()
passed = failed = 0


def check(name, cond, extra=''):
    global passed, failed
    if cond:
        passed += 1
        print(f'PASS {name}')
    else:
        failed += 1
        print(f'FAIL {name} {extra}')


def hdr(token, ip=None):
    h = {'Authorization': f'Bearer {token}'}
    if ip:
        h['X-Forwarded-For'] = ip
    return h


def login(email, password, ip='10.0.0.1', **extra):
    return c.post('/api/auth/login', json={'email': email, 'password': password, **extra},
                  headers={'X-Forwarded-For': ip})


# --- health ---
r = c.get('/api/health')
check('health', r.status_code == 200 and r.json['status'] == 'ok'
      and r.json['db'] == 'ok' and 'time' in r.json, r.data)

# --- login + session revoke via deactivate / admin reset ---
r = login('admin@sanfreight.com', 'Admin@123')
check('login', r.status_code == 200 and r.json.get('token'), r.data)
admin = r.json['token']
check('me', c.get('/api/auth/me', headers=hdr(admin)).status_code == 200)
check('me no token 401', c.get('/api/auth/me').status_code == 401)

r = c.post('/api/admin/users', json={'email': 'editor@test.local', 'password': 'Editor@1234',
                                     'role': 'editor'}, headers=hdr(admin))
check('create editor', r.status_code == 201, r.data)
editor_id = r.json['id']
editor = login('editor@test.local', 'Editor@1234', ip='10.0.0.2').json['token']
check('editor me', c.get('/api/auth/me', headers=hdr(editor)).status_code == 200)
c.patch(f'/api/admin/users/{editor_id}', json={'is_active': False}, headers=hdr(admin))
check('deactivate revokes', c.get('/api/auth/me', headers=hdr(editor)).status_code in (401, 403))
c.patch(f'/api/admin/users/{editor_id}', json={'is_active': True}, headers=hdr(admin))
check('old token still revoked after reactivate',
      c.get('/api/auth/me', headers=hdr(editor)).status_code == 401)
editor = login('editor@test.local', 'Editor@1234', ip='10.0.0.2').json['token']
c.patch(f'/api/admin/users/{editor_id}', json={'password': 'Editor@5678'}, headers=hdr(admin))
check('admin password reset revokes',
      c.get('/api/auth/me', headers=hdr(editor)).status_code == 401)
editor = login('editor@test.local', 'Editor@5678', ip='10.0.0.2').json['token']

# --- change-password: old token dies, returned token lives ---
old_admin = admin
r = c.post('/api/auth/change-password',
           json={'current_password': 'Admin@123', 'new_password': 'NewAdmin@1234'},
           headers=hdr(admin))
check('change-password returns new token', r.status_code == 200 and r.json.get('token'), r.data)
admin = r.json['token']
check('old token 401 after change-password',
      c.get('/api/auth/me', headers=hdr(old_admin)).status_code == 401)
check('new token 200 after change-password',
      c.get('/api/auth/me', headers=hdr(admin)).status_code == 200)

# --- content for calendar/bulk/analytics ---
month = datetime.utcnow().strftime('%Y-%m')
r = c.post('/api/admin/articles', json={
    'title': 'Test Article', 'slug': 'test-article', 'body': 'Body text',
    'status': 'scheduled', 'scheduled_at': f'{month}-15T10:00:00'}, headers=hdr(admin))
check('create scheduled article', r.status_code == 201, r.data)
art_a = r.json['id']
r = c.post('/api/admin/articles', json={'title': 'Draft Article', 'body': 'B'},
           headers=hdr(admin))
art_b = r.json['id']
r = c.post('/api/admin/jobs', json={'title': 'Test Job', 'description': 'D',
                                    'scheduled_at': f'{month}-20T10:00:00'},
           headers=hdr(admin))
check('create scheduled job', r.status_code == 201, r.data)
job_id = r.json['id']

# --- bulk ---
r = c.post('/api/admin/articles/bulk', json={'ids': [art_b, 'bogus-id'], 'action': 'publish'},
           headers=hdr(admin))
check('bulk articles publish counts', r.status_code == 200 and r.json['updated'] == 1
      and r.json['not_found'] == 1, r.data)
check('bulk published visible',
      c.get(f'/api/admin/articles/{art_b}', headers=hdr(admin)).json['is_published'] is True)
for action in ('trash', 'restore', 'unpublish'):
    r = c.post('/api/admin/articles/bulk', json={'ids': [art_b], 'action': action},
               headers=hdr(admin))
    check(f'bulk articles {action}', r.status_code == 200 and r.json['updated'] == 1, r.data)
check('bulk invalid action 400',
      c.post('/api/admin/articles/bulk', json={'ids': [art_b], 'action': 'nope'},
             headers=hdr(admin)).status_code == 400)
check('bulk invalid ids 400',
      c.post('/api/admin/articles/bulk', json={'ids': 'x', 'action': 'publish'},
             headers=hdr(admin)).status_code == 400)
r = c.post('/api/admin/jobs/bulk', json={'ids': [job_id], 'action': 'unpublish'},
           headers=hdr(admin))
check('bulk jobs unpublish', r.status_code == 200 and r.json['updated'] == 1, r.data)
c.post('/api/admin/jobs/bulk', json={'ids': [job_id], 'action': 'publish'}, headers=hdr(admin))
# bulk unpublish cleared the schedule; set it again for the calendar check
c.patch(f'/api/admin/jobs/{job_id}', json={'scheduled_at': f'{month}-20T10:00:00'},
        headers=hdr(admin))

# --- applications / enquiries + alerts path (SMTP unset = log only) ---
pdf = b'%PDF-1.4 test resume'
r = c.post('/api/applications', data={
    'name': 'Jane Doe', 'email': 'jane@test.local', 'job_id': job_id,
    'resume': (io.BytesIO(pdf), 'resume.pdf')}, content_type='multipart/form-data')
check('submit application', r.status_code == 201, r.data)
app1 = r.json['id']
r = c.post('/api/applications', json={'name': 'John', 'email': 'john@test.local'})
app2 = r.json['id']
r = c.post('/api/enquiries', json={'name': 'Eve', 'email': 'eve@test.local', 'message': 'Hi'})
check('submit enquiry', r.status_code == 201, r.data)
enq1 = r.json['id']
enq2 = c.post('/api/enquiries', json={'name': 'Max', 'email': 'max@test.local',
                                      'message': 'Yo'}).json['id']
r = c.post('/api/admin/applications/bulk',
           json={'ids': [app1], 'action': 'status', 'status': 'shortlisted'}, headers=hdr(admin))
check('bulk applications status', r.status_code == 200 and r.json['updated'] == 1, r.data)
r = c.post('/api/admin/applications/bulk', json={'ids': [app2], 'action': 'delete'},
           headers=hdr(admin))
check('bulk applications delete', r.status_code == 200 and r.json['deleted'] == 1, r.data)
r = c.post('/api/admin/enquiries/bulk',
           json={'ids': [enq1], 'action': 'status', 'status': 'read'}, headers=hdr(admin))
check('bulk enquiries status', r.status_code == 200 and r.json['updated'] == 1, r.data)
r = c.post('/api/admin/enquiries/bulk', json={'ids': [enq2], 'action': 'delete'},
           headers=hdr(admin))
check('bulk enquiries delete', r.status_code == 200 and r.json['deleted'] == 1, r.data)

# --- resume signed link; query-token JWT rejected ---
check('query-token resume rejected',
      c.get(f'/api/admin/applications/{app1}/resume?token={admin}').status_code == 401)
check('header resume ok',
      c.get(f'/api/admin/applications/{app1}/resume', headers=hdr(admin)).status_code == 200)
r = c.post(f'/api/admin/applications/{app1}/resume-link', headers=hdr(admin))
check('resume-link issued', r.status_code == 200 and '/resume?sig=' in r.json['url'], r.data)
signed_url = r.json['url']
check('signed resume ok', c.get(signed_url).status_code == 200)
check('tampered sig 403', c.get(signed_url[:-2] + 'xx').status_code == 403)
with app.app_context():
    exp = int(time.time()) - 10
    expired = f'/api/applications/{app1}/resume?sig={sign(f"resume:{app1}:{exp}")}&exp={exp}'
check('expired sig 403', c.get(expired).status_code == 403)

# --- analytics ---
for _ in range(3):
    c.post('/api/track', json={'path': '/en/news/test-article', 'referrer': 'https://google.com'})
for _ in range(2):
    c.post('/api/track', json={'path': '/'})
r = c.get('/api/admin/analytics?days=7', headers=hdr(admin))
check('analytics shape', r.status_code == 200 and len(r.json['daily']) == 7
      and r.json['totals']['views'] >= 5, r.data)
check('analytics per-article',
      any(a['slug'] == 'test-article' and a['views'] == 3 for a in r.json['per_article']),
      r.data)
check('analytics top paths + referrers',
      bool(r.json['top_paths']) and any(x['referrer'] == 'https://google.com'
                                        for x in r.json['referrers']), r.data)
r = c.get('/api/admin/analytics/export.csv?days=7', headers=hdr(admin))
check('analytics csv', r.status_code == 200 and r.data.startswith(b'date,views'), r.data[:80])
check('analytics auth required', c.get('/api/admin/analytics').status_code == 401)

# --- audit filter/export ---
r = c.get('/api/admin/audit-log?action=auth.login', headers=hdr(admin))
check('audit filter action', r.status_code == 200 and r.json
      and all(x['action'] == 'auth.login' for x in r.json), r.data[:200])
r = c.get('/api/admin/audit-log?q=bulk', headers=hdr(admin))
check('audit filter q', r.status_code == 200 and r.json
      and all('bulk' in x['action'] for x in r.json), r.data[:200])
today = datetime.utcnow().strftime('%Y-%m-%d')
r = c.get(f'/api/admin/audit-log?user=admin@sanfreight.com&from={today}&to={today}',
          headers=hdr(admin))
check('audit filter user+dates', r.status_code == 200 and len(r.json) > 0, r.data[:200])
r = c.get('/api/admin/audit-log/export.csv?action=auth.login', headers=hdr(admin))
check('audit csv', r.status_code == 200 and b'user_email' in r.data.split(b'\n')[0]
      and b'auth.login' in r.data, r.data[:120])
check('audit admin only', c.get('/api/admin/audit-log', headers=hdr(editor)).status_code == 403)

# --- calendar ---
r = c.get(f'/api/admin/calendar?month={month}', headers=hdr(admin))
types = {i['type'] for i in r.json['items']} if r.status_code == 200 else set()
check('calendar has article+job', types == {'article', 'job'}, r.data[:300])
check('calendar bad month 400',
      c.get('/api/admin/calendar?month=nope', headers=hdr(admin)).status_code == 400)

# --- image focal/crop ---
from PIL import Image  # noqa: E402
buf = io.BytesIO()
Image.new('RGB', (100, 50), 'red').save(buf, 'PNG')
buf.seek(0)
r = c.post('/api/admin/upload', data={
    'image': (buf, 'x.png'), 'focal_x': '25', 'focal_y': '75',
    'crop_x': '0', 'crop_y': '0', 'crop_width': '50', 'crop_height': '100'},
    content_type='multipart/form-data', headers=hdr(admin))
check('upload focal+crop', r.status_code == 201 and r.json['focal'] == {'x': 25.0, 'y': 75.0}
      and r.json['cropped'] is True, r.data)
r = c.patch(f'/api/admin/articles/{art_a}', json={'image_focal': {'x': 10, 'y': 90}},
            headers=hdr(admin))
check('article image_focal stored', r.status_code == 200
      and r.json['image_focal'] == {'x': 10.0, 'y': 90.0}, r.data)
check('focal out of range 400',
      c.patch(f'/api/admin/articles/{art_a}', json={'image_focal': {'x': 101, 'y': 1}},
              headers=hdr(admin)).status_code == 400)

# --- 2FA ---
r = c.post('/api/auth/2fa/setup', headers=hdr(admin))
check('2fa setup', r.status_code == 200 and r.json.get('secret')
      and r.json['otpauth_uri'].startswith('otpauth://totp/'), r.data)
secret = r.json['secret']
check('2fa enable wrong code 401',
      c.post('/api/auth/2fa/enable', json={'code': '000000' if totp_util.current_code(secret) != '000000' else '111111'},
             headers=hdr(admin, '10.0.0.3')).status_code == 401)
r = c.post('/api/auth/2fa/enable', json={'code': totp_util.current_code(secret)},
           headers=hdr(admin, '10.0.0.3'))
check('2fa enable', r.status_code == 200 and r.json['totp_enabled'] is True, r.data)
r = login('admin@sanfreight.com', 'NewAdmin@1234', ip='10.0.0.4')
check('login 2fa_required', r.status_code == 401 and r.json['error'] == '2fa_required', r.data)
wrong = '000000' if totp_util.current_code(secret) != '000000' else '111111'
r = login('admin@sanfreight.com', 'NewAdmin@1234', ip='10.0.0.4', totp_code=wrong)
check('login wrong 2fa code', r.status_code == 401 and r.json['error'] == '2fa_required', r.data)
r = login('admin@sanfreight.com', 'NewAdmin@1234', ip='10.0.0.4',
          totp_code=totp_util.current_code(secret))
check('login with 2fa code', r.status_code == 200 and r.json.get('token'), r.data)
admin = r.json['token']
check('2fa secret not in user dict', 'totp_secret' not in str(r.json['user']))
r = c.post('/api/auth/2fa/disable',
           json={'password': 'wrong', 'code': totp_util.current_code(secret)},
           headers=hdr(admin, '10.0.0.5'))
check('2fa disable wrong password 401', r.status_code == 401, r.data)
old_admin = admin
r = c.post('/api/auth/2fa/disable',
           json={'password': 'NewAdmin@1234', 'code': totp_util.current_code(secret)},
           headers=hdr(admin, '10.0.0.5'))
check('2fa disable returns token', r.status_code == 200 and r.json.get('token'), r.data)
admin = r.json['token']
check('2fa disable revokes old token',
      c.get('/api/auth/me', headers=hdr(old_admin)).status_code == 401)
check('login without 2fa after disable',
      login('admin@sanfreight.com', 'NewAdmin@1234', ip='10.0.0.6').status_code == 200)

# --- forgot / reset ---
r_unknown = c.post('/api/auth/forgot-password', json={'email': 'nobody@test.local'},
                   headers={'X-Forwarded-For': '10.0.0.7'})
r_known = c.post('/api/auth/forgot-password', json={'email': 'admin@sanfreight.com'},
                 headers={'X-Forwarded-For': '10.0.0.7'})
check('forgot generic 200 no enumeration',
      r_unknown.status_code == r_known.status_code == 200
      and r_unknown.json == r_known.json, (r_unknown.data, r_known.data))

sent = []
os.environ['SMTP_HOST'] = 'smtp.invalid'
os.environ['ADMIN_BASE_URL'] = 'https://admin.test'
orig_send = mailer.send_mail
mailer.send_mail = lambda to, subject, body: sent.append((to, subject, body)) or True
try:
    c.post('/api/auth/forgot-password', json={'email': 'admin@sanfreight.com'},
           headers={'X-Forwarded-For': '10.0.0.8'})
    for _ in range(50):
        if sent:
            break
        time.sleep(0.1)
finally:
    mailer.send_mail = orig_send
    del os.environ['SMTP_HOST'], os.environ['ADMIN_BASE_URL']
check('reset email sent via mailer', bool(sent)
      and 'https://admin.test/reset-password?token=' in sent[0][2], sent)
reset_token = sent[0][2].split('token=')[1].split()[0] if sent else ''
check('reset bad token 400',
      c.post('/api/auth/reset-password',
             json={'token': 'junk', 'new_password': 'ResetAdmin@123'}).status_code == 400)
r = c.post('/api/auth/reset-password',
           json={'token': reset_token, 'new_password': 'ResetAdmin@123'})
check('reset ok', r.status_code == 200, r.data)
check('reset token single-use',
      c.post('/api/auth/reset-password',
             json={'token': reset_token, 'new_password': 'ResetAdmin@456'}).status_code == 400)
check('login with reset password',
      login('admin@sanfreight.com', 'ResetAdmin@123', ip='10.0.0.9').status_code == 200)
check('pre-reset token revoked',
      c.get('/api/auth/me', headers=hdr(admin)).status_code == 401)

# --- 500 handler ---
r = c.get('/api/test-boom')
check('500 json', r.status_code == 500 and r.json['error'] == 'Internal server error', r.data)

print(f'\n{passed} passed, {failed} failed')
sys.exit(1 if failed else 0)
