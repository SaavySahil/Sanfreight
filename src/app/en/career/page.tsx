import fs from "fs";
import path from "path";
import Script from "next/script";
import PageTransition from "@/components/PageTransition";
import { withSolutionsNav } from "@/lib/solutionsNavMarkup";
import teamMembers from "../../teamMembers.json";
import { getJobs, type Job } from "@/lib/api";
import { escapeHtml, extractSanfreightFillScript, removeEmbeddedScripts } from "@/lib/legacyRender";

export const metadata = {
  title: "Career - Sanfreight",
  description: "Current open positions at Sanfreight Logistics.",
  alternates: { canonical: "https://sanfreightnew.vercel.app/career" },
  openGraph: {
    title: "Career - Sanfreight",
    description: "Current open positions at Sanfreight Logistics.",
    url: "https://sanfreightnew.vercel.app/career",
  },
};

export const revalidate = 10;

const CARDS_START_MARKER = "<!-- Put content here  -->";
const CARD_END_MARKER = '<div class="separator"></div></div>';

interface LegacyPageData {
  bodyClass: string;
  bodyHtml: string;
}

function getBaseTemplate(): LegacyPageData {
  const filePath = path.join(
    process.cwd(),
    "src",
    "content",
    "pages",
    "en",
    "career",
    "page.json"
  );
  return JSON.parse(fs.readFileSync(filePath, "utf-8"));
}

function renderCard(job: Job): string {
  const href = `/career/${encodeURIComponent(job.slug)}`;
  const meta = [job.department, job.location, job.type].filter(Boolean).join(" · ");
  return `
<a href="${href}" class="partial-job" data-filterable data-filter="" data-component="JobCard">
    <div class="dflex">

        <div class="left-container">
            <div class="date-wrapper">${escapeHtml(meta)}</div>
        </div>
        <div class="right-container">
                            <div class="title-wrapper">
                                            <span>${escapeHtml(job.title)}</span>
                                    </div>

                            <div class="preview-wrapper">
                    <p>${escapeHtml(job.description || "")}</p>
                </div>

            <div class="icons-wrapper">

            </div>

        </div>
    </div>

<div class="separator"></div></a>`;
}

export default async function CareerPage() {
  const jobs = await getJobs();
  const base = getBaseTemplate();
  const html = base.bodyHtml;

  const startIdx = html.indexOf(CARDS_START_MARKER) + CARDS_START_MARKER.length;
  const lastCardEndIdx = html.lastIndexOf(CARD_END_MARKER) + CARD_END_MARKER.length;
  const prefix = html.slice(0, startIdx);
  const suffix = html.slice(lastCardEndIdx);
  const cardsHtml = jobs.map(renderCard).join("");
  const finalHtml = prefix + cardsHtml + suffix;
  const sfFillScript = extractSanfreightFillScript(finalHtml);

  return (
    <>
      <PageTransition bodyClass={base.bodyClass} teamMembers={teamMembers} />
      <div suppressHydrationWarning={true} dangerouslySetInnerHTML={{ __html: removeEmbeddedScripts(withSolutionsNav(finalHtml)) }} />
      <Script src="/js/email-decode.min.js" strategy="afterInteractive" />
      <Script src="/js/app-16e2282a.js" strategy="afterInteractive" />
      {sfFillScript ? (
        <Script
          id="sanfreight-fill-script"
          strategy="afterInteractive"
          dangerouslySetInnerHTML={{ __html: sfFillScript }}
        />
      ) : null}
    </>
  );
}
