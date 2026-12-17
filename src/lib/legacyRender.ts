import { scrollFillTextScript } from "@/lib/scrollFillTextScript";

export function escapeHtml(input: string): string {
  return input
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function safeArticleImageUrl(input: string | null | undefined): string | null {
  const candidate = input?.trim();
  if (!candidate) return null;
  if (/^https?:\/\//i.test(candidate)) return candidate;
  if (
    candidate.startsWith("/") &&
    !candidate.startsWith("//") &&
    !candidate.includes("\\")
  ) {
    return candidate;
  }
  return null;
}

/**
 * Legacy page exports contain their own scripts, including tracking snippets
 * injected by the source host. Render their markup only; app scripts are
 * explicitly loaded by the Next.js routes, and optional analytics is consent
 * gated at the root layout.
 */
export function removeEmbeddedScripts(html: string): string {
  return html.replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, "");
}

/** Preserve the site's own fill-in markup helper while discarding scraped host scripts. */
export function extractSanfreightFillScript(html: string): string {
  const hasLegacyFillScript = /<script\b(?=[^>]*\bid=["']sf-fill-script["'])[^>]*>[\s\S]*?<\/script\s*>/i.test(html);
  const hasPreservedFillTarget = /\bdata-sf-fill-preserve(?:\s|=|>)/i.test(html);
  return hasLegacyFillScript || hasPreservedFillTarget ? scrollFillTextScript : "";
}

export function formatDotDate(dateStr: string | null): string {
  if (!dateStr) return "";
  const d = new Date(dateStr);
  const dd = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const yyyy = d.getFullYear();
  return `${dd}.${mm}.${yyyy}`;
}

export function formatSlashDate(dateStr: string | null): string {
  if (!dateStr) return "";
  const d = new Date(dateStr);
  const dd = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const yyyy = d.getFullYear();
  return `${dd}/${mm}/${yyyy}`;
}

export function formatLongDate(dateStr: string | null): string {
  if (!dateStr) return "";
  const d = new Date(dateStr);
  return d.toLocaleDateString("en-GB", { day: "2-digit", month: "long", year: "numeric" });
}

export function splitBullets(text: string | null): string[] {
  if (!text) return [];
  return text
    .split("\n")
    .map((line) => line.replace(/^[-•]\s*/, "").trim())
    .filter(Boolean);
}

const RICH_ALLOWED = new Set(["p","h2","h3","ul","ol","li","blockquote","b","strong","i","em","a","br"]);

/** CMS editor HTML -> safe website HTML. Allowlist tags, no attributes except safe links. Plain text becomes paragraphs. */
export function sanitizeRichHtml(input: string | null | undefined): string {
  if (!input) return "";
  if (!/<[a-z][\s\S]*>/i.test(input)) {
    return input.split(/\n{2,}/).map(p => `<p>${escapeHtml(p).replace(/\n/g, "<br>")}</p>`).join("");
  }
  let html = input.replace(/<(script|style|iframe|object|embed|form)[\s\S]*?<\/\1\s*>/gi, "");
  html = html.replace(/<\/?([a-z][a-z0-9]*)\b([^>]*)>/gi, (m, tagRaw, attrs) => {
    const tag = String(tagRaw).toLowerCase();
    if (!RICH_ALLOWED.has(tag)) return "";
    if (m.startsWith("</")) return `</${tag}>`;
    if (tag === "br") return "<br>";
    if (tag === "a") {
      const href = /href\s*=\s*"([^"]*)"|href\s*=\s*'([^']*)'/i.exec(attrs);
      const url = (href?.[1] || href?.[2] || "").trim();
      return /^https?:\/\//i.test(url) ? `<a href="${escapeHtml(url)}" rel="noopener noreferrer">` : "<a>";
    }
    return `<${tag}>`;
  });
  return html;
}

/** Requirements editor HTML -> bullet lines keeping inline bold/italic/links. */
export function richBullets(input: string | null | undefined): string[] {
  if (!input) return [];
  const li = [...input.matchAll(/<li[^>]*>([\s\S]*?)<\/li>/gi)].map(m => sanitizeRichHtml(m[1]).replace(/<\/?p>/g, "").trim());
  if (li.length) return li.filter(Boolean);
  return splitBullets(input.replace(/<\/(p|div|h2|h3|blockquote)>/gi, "\n").replace(/<br\s*\/?>/gi, "\n"))
    .map(line => sanitizeRichHtml(line).replace(/<\/?p>/g, "").trim())
    .filter(Boolean);
}
