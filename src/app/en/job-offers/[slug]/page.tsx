import fs from "fs";
import path from "path";
import { notFound } from "next/navigation";
import Script from "next/script";
import { getJobBySlug, type Job } from "@/lib/api";
import PageTransition from "@/components/PageTransition";
import { withSolutionsNav } from "@/lib/solutionsNavMarkup";
import teamMembers from "@/app/teamMembers.json";
import { escapeHtml, removeEmbeddedScripts, richBullets, safeArticleImageUrl, sanitizeRichHtml } from "@/lib/legacyRender";

export const revalidate = 10;

interface PageProps {
  params: Promise<{ slug: string }>;
}

interface LegacyPageData {
  title: string;
  description: string;
  bodyClass: string;
  bodyHtml: string;
}

// Canonical public URL is /career/<slug> (rewritten to this internal route
// in next.config.ts; /job-offers/<slug> permanently redirects there).
// The CMS API is the only source of truth: a job that is inactive,
// scheduled for the future, trashed, or unknown returns 404 here and is
// not listed on /career. No legacy static fallback, so unpublishing a job
// in the CMS really takes its page offline.

// Reference template: one of the real migrated jobs. Every job detail page
// shares the exact same site markup/CSS (hero, description, requirements
// list) — only these dynamic fields differ per job.
function getReferenceTemplate(): LegacyPageData {
  const filePath = path.join(
    process.cwd(),
    "src",
    "content",
    "pages",
    "en",
    "job-offers",
    "administrative-sales-support",
    "page.json"
  );
  return JSON.parse(fs.readFileSync(filePath, "utf-8"));
}

const OLD_TITLE = "Administrative &amp; Sales Support";
const OLD_DESC_MARKER = '<div class="description" data-animation="reveal-lines">\n                <p>';
const LISTS_INNER_MARKER = '<div class="module module-lists"';
const SECTION_END_MARKER = "</div></section>";

function renderBullet(html: string): string {
  return `<div class="options-texts">
                                                        ${html}                                                    </div>

<div class="separator"></div>`;
}

function renderRequirementsCard(bullets: string[]): string {
  if (bullets.length === 0) return "";
  return `
                                    <div class="information-card-wrapper">
                    <div class="information-card">

                        <div class="left">
                                                            <div class="title-w">
                                    <div class="title">
                                        Requirements                                    </div>
                                </div>
                                                    </div>
                        <div class="right">

                                                                                                <div class="options-title-w">
                                                                            </div>

                                                                            <div class="options-texts-w">
                                                                                                                                                ${bullets.map(renderBullet).join("")}
                                    </div>

                        </div>
                    </div>

<div class="separator"></div></div>`;
}

function renderJobHtml(job: Job, base: LegacyPageData): string {
  let html = base.bodyHtml;

  const newTitle = job.title.replace(/&/g, "&amp;");
  html = html.split(OLD_TITLE).join(newTitle);

  const descStart = html.indexOf(OLD_DESC_MARKER);
  if (descStart !== -1) {
    const pStart = descStart + OLD_DESC_MARKER.length;
    const pEnd = html.indexOf("</p>", pStart);
    if (pEnd !== -1) {
      html =
        html.slice(0, descStart + OLD_DESC_MARKER.length - "<p>".length) +
        sanitizeRichHtml(job.description || "") +
        html.slice(pEnd + "</p>".length);
    }
  }

  const listsIdx = html.indexOf(LISTS_INNER_MARKER);
  if (listsIdx !== -1) {
    const innerMarker = '<div class="inner">';
    const innerIdx = html.indexOf(innerMarker, listsIdx);
    const innerStart = innerIdx + innerMarker.length;
    const sectionEndIdx = html.indexOf(SECTION_END_MARKER, innerStart);
    if (innerIdx !== -1 && sectionEndIdx !== -1) {
      const bullets = richBullets(job.requirements);
      html =
        html.slice(0, innerStart) + renderRequirementsCard(bullets) + html.slice(sectionEndIdx);
    }
  }

  return html;
}

export async function generateMetadata({ params }: PageProps) {
  const { slug } = await params;
  const job = await getJobBySlug(slug);
  if (job) {
    const title = job.meta_title || `${job.title} - Sanfreight`;
    const description =
      job.meta_description || job.description?.slice(0, 200) || undefined;
    const ogImage = safeArticleImageUrl(job.og_image || job.thumbnail);
    const images = ogImage
      ? [{ url: ogImage, alt: job.image_alt || job.title }]
      : undefined;
    const canonical = `https://sanfreightnew.vercel.app/career/${encodeURIComponent(slug)}`;
    return {
      title,
      description,
      alternates: { canonical },
      openGraph: { title, description, type: "website" as const, url: canonical, images },
      twitter: {
        card: "summary_large_image" as const,
        title,
        description,
        images: ogImage ? [ogImage] : undefined,
      },
    };
  }
  return { title: "Job not found - Sanfreight" };
}

export default async function JobDetailPage({ params }: PageProps) {
  const { slug } = await params;
  const job = await getJobBySlug(slug);
  if (!job) notFound();

  const base = getReferenceTemplate();
  const finalHtml = renderJobHtml(job, base);
  return (
    <>
      <PageTransition bodyClass={base.bodyClass} teamMembers={teamMembers} />
      {/* Read by CmsForms so ApplyPopin posts this job's id to the CMS. */}
      <div data-cms-job-id={job.id} hidden />
      <div suppressHydrationWarning={true} dangerouslySetInnerHTML={{ __html: removeEmbeddedScripts(withSolutionsNav(finalHtml)) }} />
      <Script src="/js/email-decode.min.js" strategy="afterInteractive" />
      <Script src="/js/app-16e2282a.js" strategy="afterInteractive" />
    </>
  );
}
