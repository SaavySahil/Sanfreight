import json
import os
import threading
import urllib.request


def notify_website(tags):
    """Tell the public website to drop its CMS cache right now.

    Fire-and-forget in a thread so admin saves never wait on the website.
    Env: WEBSITE_REVALIDATE_URL, REVALIDATE_SECRET. No-op when unset.
    """
    url = os.environ.get('WEBSITE_REVALIDATE_URL', '').strip()
    secret = os.environ.get('REVALIDATE_SECRET', '').strip()
    if not url or not secret:
        return

    def _send():
        try:
            req = urllib.request.Request(
                url,
                data=json.dumps({'tags': list(tags)}).encode(),
                headers={
                    'Content-Type': 'application/json',
                    'x-revalidate-secret': secret,
                },
                method='POST',
            )
            urllib.request.urlopen(req, timeout=5).read()
        except Exception:
            pass  # 10s fallback revalidation on the website covers a miss

    threading.Thread(target=_send, daemon=True).start()
