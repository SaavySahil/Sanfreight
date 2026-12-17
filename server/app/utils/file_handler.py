import os, uuid, io
from flask import current_app
ALLOWED_RESUME_EXTENSIONS = {'pdf', 'doc', 'docx'}
ALLOWED_IMAGE_EXTENSIONS = {'jpg', 'jpeg', 'png', 'webp', 'gif'}
def _allowed_file(filename, allowed):
    return '.' in filename and filename.rsplit('.', 1)[1].lower() in allowed
def _read(file):
    try: file.stream.seek(0)
    except Exception: pass
    data = file.read() or b''
    try: file.stream.seek(0)
    except Exception: pass
    return data
def sniff_resume(ext, data):
    if ext == 'pdf': return data[:4] == b'%PDF'
    if ext == 'doc': return data[:8] == bytes.fromhex('d0cf11e0a1b11ae1')
    if ext == 'docx': return data[:4] == b'PK\x03\x04'
    return False
def sniff_image(data):
    if data[:3] == b'\xff\xd8\xff': return 'jpg'
    if data[:8] == bytes.fromhex('89504e470d0a1a0a'): return 'png'
    if data[:4] == b'RIFF' and data[8:12] == b'WEBP': return 'webp'
    if data[:6] in (b'GIF87a', b'GIF89a'): return 'gif'
    return None
def save_resume(file):
    if not file or file.filename == '': return None
    if not _allowed_file(file.filename, ALLOWED_RESUME_EXTENSIONS):
        raise ValueError('Invalid file type. Allowed: pdf, doc, docx')
    ext = file.filename.rsplit('.', 1)[1].lower()
    data = _read(file)
    if not data: raise ValueError('Resume file is empty')
    if not sniff_resume(ext, data):
        raise ValueError('Resume file content does not match its type. Allowed: pdf, doc, docx')
    filename = f'{uuid.uuid4()}.{ext}'
    folder = os.path.join(current_app.config['UPLOAD_FOLDER'], 'resumes')
    os.makedirs(folder, exist_ok=True)
    with open(os.path.join(folder, filename), 'wb') as f: f.write(data)
    return filename
def get_resume_path(filename):
    if not filename: return None
    return os.path.join(current_app.config['UPLOAD_FOLDER'], 'resumes', os.path.basename(filename))
def _apply_crop(img, crop):
    """crop: {x,y,width,height} as percentages (0-100) of the image."""
    w, h = img.size
    x = max(0.0, min(100.0, float(crop['x']))); y = max(0.0, min(100.0, float(crop['y'])))
    cw = max(0.0, min(100.0 - x, float(crop['width'])))
    ch = max(0.0, min(100.0 - y, float(crop['height'])))
    if cw <= 0 or ch <= 0:
        raise ValueError('Crop width/height must be greater than 0')
    box = (int(w * x / 100), int(h * y / 100),
           max(int(w * (x + cw) / 100), int(w * x / 100) + 1),
           max(int(h * (y + ch) / 100), int(h * y / 100) + 1))
    return img.crop(box)


def save_image(file, crop=None):
    if not file or file.filename == '': return None
    if not _allowed_file(file.filename, ALLOWED_IMAGE_EXTENSIONS):
        raise ValueError('Invalid file type. Allowed: jpg, jpeg, png, webp')
    data = _read(file)
    kind = sniff_image(data)
    if not kind:
        raise ValueError('Image file content is not a valid jpg, png, webp or gif image')
    folder = os.path.join(current_app.config['UPLOAD_FOLDER'], 'images')
    os.makedirs(folder, exist_ok=True)
    try:
        from PIL import Image
        img = Image.open(io.BytesIO(data)); img.load()
        if img.mode not in ('RGB', 'RGBA'):
            img = img.convert('RGBA' if 'transparency' in img.info or img.mode in ('P','LA') else 'RGB')
        if crop:
            img = _apply_crop(img, crop)
        img.thumbnail((1600, 1600))
        filename = f'{uuid.uuid4()}.webp'
        img.save(os.path.join(folder, filename), 'WEBP', quality=82, method=4)
        return filename
    except ValueError:
        raise
    except Exception:
        if crop:
            raise ValueError('Could not crop this image')
        pass  # Pillow missing/failed: store sniffed original
    ext = 'jpg' if kind == 'jpg' else kind
    filename = f'{uuid.uuid4()}.{ext}'
    with open(os.path.join(folder, filename), 'wb') as f: f.write(data)
    return filename
