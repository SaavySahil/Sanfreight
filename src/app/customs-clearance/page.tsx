import type { Metadata } from "next";
import NewLayoutServicePage from "@/components/NewLayoutServicePage";
import { CUSTOMS_SECTIONS_HTML } from "@/lib/customsSections";
import { logisticsServiceContent } from "@/lib/logisticsServiceContent";

export const metadata: Metadata = {
  title: "Customs Clearance Services | SanFreight Logistics",
  description: "Import and export customs clearance support for international freight, including shipment documentation, declaration coordination and border updates.",
  keywords: ["customs clearance", "import customs clearance", "export customs clearance", "customs documentation", "SanFreight Logistics"],
  alternates: { canonical: "https://sanfreightnew.vercel.app/customs-clearance" },
  openGraph: {
    type: "website",
    locale: "en_US",
    title: "Customs Clearance Services | SanFreight Logistics",
    description: "Import and export customs clearance support for international freight, including shipment documentation, declaration coordination and border updates.",
    url: "https://sanfreightnew.vercel.app/customs-clearance",
    siteName: "SanFreight Logistics",
  },
};
export const dynamic = "force-dynamic";

export default function CustomsClearancePage() {
  return (
    <NewLayoutServicePage
      service={logisticsServiceContent.customs}
      sectionsHtml={CUSTOMS_SECTIONS_HTML}
      heroImage={{
        desktop: "/images/customs-hero-inspection-portal.webp",
        mobile: "/images/customs-hero-inspection-portal-mobile.webp",
      }}
    />
  );
}
