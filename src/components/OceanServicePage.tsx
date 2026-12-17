import Script from "next/script";
import { preparePage } from "@/components/LogisticsServicePage";
import { logisticsServiceContent } from "@/lib/logisticsServiceContent";
import { OCEAN_SECTIONS_HTML, OCEAN_SVC_CSS, OCEAN_SVC_SCRIPT } from "@/lib/oceanSections";
import PageTransition from "@/components/PageTransition";
import { scrollFillPreserveStyle, scrollFillTextScript } from "@/lib/scrollFillTextScript";

function matchingElementEnd(html: string, start: number, tagName: string): number {
  const tags = new RegExp(`<\\/?${tagName}\\b[^>]*>`, "gi");
  tags.lastIndex = html.indexOf(">", start) + 1;
  let depth = 1;
  let match: RegExpExecArray | null;
  while ((match = tags.exec(html))) {
    depth += match[0].startsWith("</") ? -1 : 1;
    if (depth === 0) return tags.lastIndex;
  }
  return -1;
}

// Ocean Freight in the new services layout (Sahil's reference design,
// 5 Dec 2026). The page shell — header, panel navigation, interloader,
// contact popin, CTA and footer — is produced by the exact same
// preparePage() pipeline as the other service pages, so the nav and
// footer stay byte-identical to the current site. Only the content
// modules inside #pagebuilder are replaced with the new sections.
function buildOceanBody() {
  const { body: prepared, safeTeamScript } = preparePage(logisticsServiceContent.ocean);
  let body = prepared;
  const pbStart = body.indexOf('<section id="pagebuilder"');
  if (pbStart < 0) throw new Error("pagebuilder not found");
  const fcStart = body.indexOf('<div class="footer-container"', pbStart);
  if (fcStart < 0) throw new Error("footer-container not found");
  const contentStart = body.indexOf(">", pbStart) + 1;
  let keepUntil = contentStart;
  const firstDiv = body.indexOf("<div", contentStart);
  if (firstDiv >= 0 && firstDiv < fcStart) {
    const openTagEnd = body.indexOf(">", firstDiv);
    const openTag = body.slice(firstDiv, openTagEnd + 1);
    if (!openTag.includes("module")) {
      const end = matchingElementEnd(body, firstDiv, "div");
      if (end > 0 && end <= fcStart) keepUntil = end;
    }
  }
  // Sahil's call (5 Dec): the page keeps its CURRENT hero section exactly
  // as it is. Keep the existing hero module too; the new layout sections
  // start below it.
  const heroStart = body.indexOf('<div class="module hero', keepUntil);
  if (heroStart >= 0 && heroStart < fcStart) {
    const heroEnd = matchingElementEnd(body, heroStart, "div");
    if (heroEnd > 0 && heroEnd <= fcStart) keepUntil = heroEnd;
  }
  body =
    body.slice(0, keepUntil) +
    `<div class="svc">${OCEAN_SECTIONS_HTML}</div>` +
    body.slice(fcStart);
  // Ocean hero image (Sahil, 17 Dec 2026): container ship across open
  // waters. Layout, crop and overlay stay exactly as the hero module has
  // them; only the picture sources change, ocean page only.
  body = body
    .replace(
      "/scraped-preview/images/Mimco-platform-presentation-de-la-plateforme-investisseur.jpg--1920x1080-c.jpg",
      "/images/ocean-hero-container-ship.webp",
    )
    .replace(
      "/scraped-preview/images/Mimco-platform-presentation-de-la-plateforme-investisseur.jpg--375x812-c.jpg",
      "/images/ocean-hero-container-ship-mobile.webp",
    );
  return { body, safeTeamScript };
}

export const dynamic = "force-dynamic";

export default function OceanServicePage() {
  const { body, safeTeamScript } = buildOceanBody();
  return (
    <>
      <link rel="stylesheet" href="/scraped-preview/css-branded/app-DBwBKX7p.css" precedence="default" />
      <PageTransition bodyClass="" revealImmediately />
      <style>{`
        #pagebuilder { overflow: visible; background-color: var(--black); }
        #logistics-platform-page :is(
          .module.hero .description,
          .module.hero .bottom .main-title,
          .module.projects .title,
          .module.projects-slideshow .header-wrapper .title,
          .module.invest .title,
          .module.invest .secondary-container .title-secondary,
          .module.graph .content-container .title,
          .module.texts .text-wrapper h2,
          .module.faq h2,
          .module.invest-steps .wrapper .title,
          .module.services .content-container .content-wrapper .description,
          .module.cards h2,
          .module.cards .cards-container .card-wrapper .title,
          .module-text-and-description .title-wrapper .title,
          .module.presentation .title,
          .module.inline-key-numbers .content-container .title,
          .module.newsletter .content-container .content-wrapper .title,
          .module.rewards .content-container .content-wrapper .title,
          .module.team-slideshow .header-wrapper .title,
          .module.multiple-texts .title-wrapper .title,
          .module.multiple-texts .content-wrapper .secondary-title,
          .module.strategies .title-wrapper .title,
          .module.strategies .content-container .content-wrapper .secondary-title
        ) span {
          font-family: Aeonik !important;
          font-style: normal !important;
        }
        #logistics-platform-page .module.projects-slideshow .slideshow-container .slide .project-card .project-image {
          border-radius: clamp(44px, 5vw, 75px) 3px clamp(44px, 5vw, 75px) 3px;
        }
        /* Supporting section title: plain white. The scraped sheet colors it
           brand gold and shades it with a gradient overlay (:after). */
        #logistics-platform-page .module.invest .title {
          color: var(--white);
        }
        #logistics-platform-page .module.invest .title:after {
          content: none;
        }
        #logistics-platform-page .sf-hero-title-break { display: none; }
        @media (min-width: 1160px) {
          #logistics-platform-page .module.hero.centered .main-title { max-width: 1100px !important; }
          
          #logistics-platform-page .sf-hero-title-break { display: block; }
        }
        #pagebuilder .canvas-interactive-image { filter: hue-rotate(-90deg) saturate(1.1); }
        #pagebuilder img[src*="/icon-acces-immobilier-institutionnel.svg"],
        #pagebuilder img[src*="/icon-accompagnement.svg"],
        #pagebuilder img[src*="/icon-documents-centralises.svg"],
        #pagebuilder img[src*="/icon-subscription.svg"] { filter: hue-rotate(-90deg) saturate(1.1); }
        #logistics-platform-page #footer span { color: inherit !important; }
        #logistics-platform-page #footer .partial-localisations .localisation-card .address,
        #logistics-platform-page #footer .partial-localisations .localisation-card .address span,
        #logistics-platform-page #footer .partial-localisations .localisation-card .address a {
          color: #fff6 !important;
        }
        #logistics-platform-page #footer .scroll-top {
          background: #221d3e !important;
          color: var(--white) !important;
        }
        #logistics-platform-page #footer .scroll-top:before { background-color: #ffcc00 !important; }
        #logistics-platform-page #footer .scroll-top span { color: var(--white) !important; }
        #logistics-platform-page #footer .scroll-top:hover span { color: var(--black) !important; }
        html:has(#logistics-platform-page) .iubenda-tp-btn,
        html:has(#logistics-platform-page) .iubenda-cs-preferences-link,
        html:has(#logistics-platform-page) button[aria-label*="consentement"] {
          display: none !important;
        }
      `}</style>
      <style>{OCEAN_SVC_CSS}</style>
      <style id="sanfreight-preserved-scroll-fill-style">{scrollFillPreserveStyle}</style>
      <div id="logistics-platform-page" suppressHydrationWarning dangerouslySetInnerHTML={{ __html: body }} />
      <Script
        id="sanfreight-service-contact-cta"
        strategy="afterInteractive"
        dangerouslySetInnerHTML={{
          __html: `(() => {
            const page = document.getElementById("logistics-platform-page");
            if (!page || page.dataset.serviceContactCtaBound) return;
            page.dataset.serviceContactCtaBound = "true";
            page.addEventListener("click", (event) => {
              const target = event.target;
              if (!(target instanceof Element)) return;
              const trigger = target.closest("[data-sanfreight-contact-trigger]");
              if (!trigger || !page.contains(trigger)) return;
              event.preventDefault();
              event.stopPropagation();
              event.stopImmediatePropagation();
              page.querySelector("#contact .cta-custom")?.click();
            }, true);

          })();`,
        }}
      />
      {safeTeamScript && (
        <Script id="mimco-team-members" strategy="afterInteractive" dangerouslySetInnerHTML={{ __html: safeTeamScript }} />
      )}
      <Script src="/scraped-preview/js/email-decode.min.js" strategy="afterInteractive" />
      <Script src="/js/app-16e2282a.js" strategy="afterInteractive" />
      <Script src="/scraped-preview/js/app-yqyc1a_n.js" type="module" strategy="afterInteractive" />
      <Script
        id="sanfreight-ocean-svc"
        strategy="afterInteractive"
        dangerouslySetInnerHTML={{
          __html: `(() => { const svc = document.querySelector("#logistics-platform-page .svc"); if (!svc || svc.dataset.bound) return; svc.dataset.bound = "1"; ${OCEAN_SVC_SCRIPT} })();`,
        }}
      />
      <Script
        id="sanfreight-service-scroll-fill"
        strategy="afterInteractive"
        dangerouslySetInnerHTML={{ __html: scrollFillTextScript }}
      />
    </>
  );
}
