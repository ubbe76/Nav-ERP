/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // The app version shown at the bottom of the sidebar — read from this
  // package.json at build time, so it follows every version bump.
  env: { NEXT_PUBLIC_APP_VERSION: require("./package.json").version },
  // Hosts the dev server may be reached through (Next.js blocks cross-origin
  // requests to /_next/* dev resources from unlisted hosts, which silently
  // kills all client-side JS on the page).
  allowedDevOrigins: ["dev.cibbe.org", "192.168.1.215"],
  experimental: {
    // Next buffers every request it passes on (the /api/v1 rewrite too)
    // and cuts the body at this size — 10 MB by default, so a 15 MB drawing
    // reached the API truncated and the upload ended in a bare 500. The API
    // sets the real limits and answers 413: 20 MB per file, 64 MB for an
    // import batch, several files in one request in Fakturainkorgen and
    // Ordererkännanden. Above this size the upload still fails without a
    // message.
    proxyClientMaxBodySize: "100mb",
  },
  // Same-origin API proxy: the browser only ever talks to the web origin,
  // which forwards /api/v1/* to the API server. This makes the app reachable
  // through any hostname (LAN IP, tunnel domain, ...) without CORS, cookie
  // SameSite, or https→http mixed-content issues. INTERNAL_API_URL is the
  // Docker-network address of the api container; the localhost fallback
  // covers running `npm run dev:web` directly on the host.
  // "Maskiner" was renamed to "Resurser" — keep old bookmarks working.
  async redirects() {
    return [
      // Artikelgrupper was renamed Varugrupper — keep old bookmarks working.
      { source: "/artikelgrupper", destination: "/varugrupper", permanent: false },
      { source: "/tillverkning/maskiner", destination: "/tillverkning/resurser", permanent: true },
      // Personal & lön became its own main menu — keep old bookmarks working.
      { source: "/tillverkning/personal", destination: "/personal/anstallda", permanent: false },
      { source: "/tillverkning/personal/:id", destination: "/personal/anstallda/:id", permanent: false },
      { source: "/tillverkning/attestering", destination: "/personal/attestering", permanent: false },
      { source: "/tillverkning/loneunderlag", destination: "/personal/loneunderlag", permanent: false },
      { source: "/tillverkning/lonekoder", destination: "/personal/lonekoder", permanent: false },
    ];
  },
  async rewrites() {
    const apiUrl = process.env.INTERNAL_API_URL ?? "http://localhost:4000";
    return [{ source: "/api/v1/:path*", destination: `${apiUrl}/api/v1/:path*` }];
  },
};

module.exports = nextConfig;
