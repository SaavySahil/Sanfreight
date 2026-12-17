"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";

/**
 * Fire-and-forget pageview beacon for News / Career list + detail pages.
 * Sends only the path (no PII, no referrer, no user agent beyond what the
 * browser sends by default) to the CMS: POST {cmsBase}/api/track {path}.
 */
const TRACKED = /^\/en\/(news|career|job-offers)(\/|$)/;

export default function TrackBeacon({ cmsBase }: { cmsBase: string }) {
  const pathname = usePathname();
  const lastSent = useRef<string | null>(null);

  useEffect(() => {
    if (!pathname || !TRACKED.test(pathname)) return;
    if (lastSent.current === pathname) return;
    lastSent.current = pathname;
    fetch(`${cmsBase.replace(/\/$/, "")}/api/track`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ path: pathname }),
      keepalive: true,
    }).catch(() => {
      // Analytics must never affect the page.
    });
  }, [pathname, cmsBase]);

  return null;
}
