import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  async redirects() {
    return [
      // Canonical job detail URL is /career/<slug> (same path the CMS
      // "View on website" link builds). Old /job-offers URLs redirect there.
      { source: "/job-offers", destination: "/career", permanent: true },
      { source: "/job-offers/:slug", destination: "/career/:slug", permanent: true },
      { source: "/en/job-offers", destination: "/career", permanent: true },
      { source: "/en/job-offers/:slug", destination: "/career/:slug", permanent: true },
      { source: "/en", destination: "/", permanent: true },
      { source: "/en/:path*", destination: "/:path*", permanent: true },
    ];
  },
  async rewrites() {
    return [
      {
        source: "/scraped-preview/wp-content/themes/mimco/resources/assets/images/image.png",
        destination: "/wp-content/themes/mimco/resources/assets/images/interactive-image-background.png",
      },
      {
        source: "/wp-content/themes/mimco/resources/assets/images/image.png",
        destination: "/wp-content/themes/mimco/resources/assets/images/interactive-image-background.png",
      },
      { source: "/career", destination: "/en/career" },
      { source: "/career/:slug", destination: "/en/job-offers/:slug" },
      { source: "/news", destination: "/en/news" },
      { source: "/news/:slug", destination: "/en/news/:slug" },
    ];
  },
};

export default nextConfig;
