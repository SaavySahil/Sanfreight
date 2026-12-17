import os
import re
from flask import Flask, request, make_response
from flask_cors import CORS
from .extensions import db, migrate
from .config import config

# Origins always allowed regardless of env var
_ALWAYS_ALLOWED = re.compile(
    r'^https?://(localhost|127\.0\.0\.1)(:\d+)?$'
    r'|^https://[\w-]+\.vercel\.app$'
    r'|^https://[\w-]+\.pages\.dev$'
    r'|^https://[\w-]+\.onrender\.com$'
    r'|^https://[\w-]+\.github\.io$'
)


def _is_allowed_origin(origin):
    if not origin:
        return False
    # Check regex patterns
    if _ALWAYS_ALLOWED.match(origin):
        return True
    return False


def create_app(config_name=None):
    if config_name is None:
        config_name = os.environ.get('FLASK_ENV', 'development')

    app = Flask(__name__)
    app.config.from_object(config.get(config_name, config['default']))

    # Ensure upload folder exists
    os.makedirs(app.config['UPLOAD_FOLDER'], exist_ok=True)
    os.makedirs(os.path.join(app.config['UPLOAD_FOLDER'], 'resumes'), exist_ok=True)
    os.makedirs(os.path.join(app.config['UPLOAD_FOLDER'], 'images'), exist_ok=True)

    # Extensions
    db.init_app(app)
    migrate.init_app(app, db)

    @app.before_request
    def handle_options():
        if request.method == 'OPTIONS':
            origin = request.headers.get('Origin', '')
            if _is_allowed_origin(origin):
                resp = make_response('', 204)
                resp.headers['Access-Control-Allow-Origin'] = origin
                resp.headers['Access-Control-Allow-Headers'] = 'Content-Type, Authorization'
                resp.headers['Access-Control-Allow-Methods'] = 'GET, POST, PUT, DELETE, OPTIONS, PATCH'
                resp.headers['Access-Control-Max-Age'] = '3600'
                return resp

    @app.after_request
    def add_security_headers(response):
        response.headers.setdefault('X-Frame-Options', 'DENY')
        response.headers.setdefault('X-Content-Type-Options', 'nosniff')
        response.headers.setdefault('Referrer-Policy', 'strict-origin-when-cross-origin')
        response.headers.setdefault('Strict-Transport-Security', 'max-age=31536000; includeSubDomains')
        response.headers.setdefault('Permissions-Policy', 'camera=(), microphone=(), geolocation=()')
        # Permissive enough for the admin SPA + API + uploaded images
        response.headers.setdefault('Content-Security-Policy',
            "default-src 'self'; script-src 'self' 'unsafe-inline' 'unsafe-eval'; "
            "style-src 'self' 'unsafe-inline' https:; img-src 'self' data: blob: https:; "
            "font-src 'self' data: https:; connect-src 'self' https:; "
            "frame-ancestors 'none'; base-uri 'self'; form-action 'self'")
        return response

    @app.after_request
    def add_cors_headers(response):
        origin = request.headers.get('Origin', '')
        if _is_allowed_origin(origin):
            response.headers['Access-Control-Allow-Origin'] = origin
            response.headers['Access-Control-Allow-Headers'] = 'Content-Type, Authorization'
            response.headers['Access-Control-Allow-Methods'] = 'GET, POST, PUT, DELETE, OPTIONS, PATCH'
        return response

    # Register blueprints
    from .routes.auth import auth_bp
    from .routes.jobs import jobs_bp
    from .routes.applications import applications_bp
    from .routes.content import content_bp
    from .routes.articles import articles_bp
    from .routes.admin_extra import extra_bp

    app.register_blueprint(auth_bp, url_prefix='/api/auth')
    app.register_blueprint(jobs_bp, url_prefix='/api')
    app.register_blueprint(applications_bp, url_prefix='/api')
    app.register_blueprint(content_bp, url_prefix='/api')
    app.register_blueprint(articles_bp, url_prefix='/api')
    app.register_blueprint(extra_bp, url_prefix='/api')

    @app.errorhandler(404)
    def _404(e):
        from flask import jsonify
        return jsonify({'error': 'Not found', 'message': 'Not found'}), 404

    @app.errorhandler(413)
    def _413(e):
        from flask import jsonify
        return jsonify({'error': 'File too large', 'message': 'File too large'}), 413

    # Serve uploaded files
    from flask import send_from_directory

    @app.route('/api/uploads/<path:filename>')
    def serve_upload(filename):
        return send_from_directory(app.config['UPLOAD_FOLDER'], filename)

    # Health check endpoint
    @app.route('/health')
    def health():
        return {'status': 'ok'}, 200

    # Auto-seed admin user and content fields — retry up to 3× for slow DB wakeup
    import time

    def _init_db():
        for attempt in range(3):
            try:
                from . import models  # noqa: F401  (register all tables)
                db.create_all()
                _ensure_columns()
                _seed_defaults()
                app.logger.info('DB initialized successfully')
                return
            except Exception as e:
                app.logger.error(f'DB init attempt {attempt + 1}/3 failed: {e}')
                if attempt < 2:
                    time.sleep(5)
        app.logger.error('DB init failed after 3 attempts — tables may not exist')

    with app.app_context():
        _init_db()

    return app


_ADDITIVE_COLUMNS = {
    'job_application': {'status': "VARCHAR(20) DEFAULT 'new'", 'notes': 'TEXT'},
    'article': {'meta_title': 'VARCHAR(255)', 'meta_description': 'VARCHAR(500)',
                'og_image': 'VARCHAR(500)', 'image_alt': 'VARCHAR(255)',
                'deleted_at': 'DATETIME', 'scheduled_at': 'DATETIME'},
    'job': {'meta_title': 'VARCHAR(255)', 'meta_description': 'VARCHAR(500)',
            'og_image': 'VARCHAR(500)', 'image_alt': 'VARCHAR(255)',
            'deleted_at': 'DATETIME', 'scheduled_at': 'DATETIME'},
    'admin_user': {'name': 'VARCHAR(255)', "role": "VARCHAR(20) DEFAULT 'admin'",
                   'is_active': 'BOOLEAN DEFAULT 1', 'updated_at': 'DATETIME'},
}


def _ensure_columns():
    """Additive migration on startup: ALTER TABLE ADD COLUMN for any missing
    column (SQLite + Postgres), new tables come from db.create_all().
    Existing rows keep working; no column is ever dropped or renamed."""
    from sqlalchemy import inspect, text
    inspector = inspect(db.engine)
    tables = inspector.get_table_names()
    is_pg = db.engine.dialect.name == 'postgresql'
    with db.engine.begin() as conn:
        for table, cols in _ADDITIVE_COLUMNS.items():
            if table not in tables:
                continue
            existing = {c['name'] for c in inspector.get_columns(table)}
            for col, ddl in cols.items():
                if col in existing:
                    continue
                d = ddl.replace('DATETIME', 'TIMESTAMP') if is_pg else ddl
                if is_pg:
                    d = d.replace('BOOLEAN DEFAULT 1', 'BOOLEAN DEFAULT TRUE')
                conn.execute(text(f'ALTER TABLE "{table}" ADD COLUMN "{col}" {d}'))
        # Backfill roles/active for pre-existing admins
        if 'admin_user' in tables:
            conn.execute(text("UPDATE admin_user SET role='admin' WHERE role IS NULL OR role=''"))
            if is_pg:
                conn.execute(text("UPDATE admin_user SET is_active=TRUE WHERE is_active IS NULL"))
            else:
                conn.execute(text("UPDATE admin_user SET is_active=1 WHERE is_active IS NULL"))


def _seed_defaults():
    from .models.admin import AdminUser
    from .models.content import ContentField

    if AdminUser.query.count() == 0:
        admin = AdminUser(email='admin@sanfreight.com', name='Admin', role='admin', is_active=True)
        admin.set_password('Admin@123')
        db.session.add(admin)

    default_fields = {
        'home_hero_tagline': 'Connecting Your Business To Opportunities Across Global Markets',
        'about_summary': 'Sanfreight Logistics delivers integrated logistics solutions that simplify global trade — from air and ocean freight to customs clearance and end-to-end supply chain management.',
        'careers_hero_tagline': 'Build Your Career With Us',
    }
    for key, value in default_fields.items():
        if not ContentField.query.get(key):
            db.session.add(ContentField(key=key, value=value))

    db.session.commit()
