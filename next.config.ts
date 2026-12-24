import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The round "N" button sits on top of the menu, and people run the app with `pnpm dev`.
  devIndicators: false,
  serverExternalPackages: ["playwright", "unpdf"],
  // Another website must not show TrackJob in a frame and let you click in it without knowing.
  headers: async () => [
    {
      source: "/:path*",
      headers: [
        { key: "Content-Security-Policy", value: "frame-ancestors 'self'" },
        { key: "X-Frame-Options", value: "SAMEORIGIN" },
        { key: "X-Content-Type-Options", value: "nosniff" },
      ],
    },
  ],
  // Old addresses live on in notes and bookmarks.
  redirects: async () => [
    { source: "/queue", destination: "/lamaran/kirim", permanent: false },
    { source: "/tracker", has: [{ type: "query", key: "view", value: "board" }], destination: "/lamaran", permanent: false },
    { source: "/tracker", destination: "/lamaran?view=list", permanent: false },
  ],
  experimental: {
    // A CV may be 15 MB, plus the form around it. The proxy keeps its own copy of the body.
    serverActions: { bodySizeLimit: "16mb" },
    proxyClientMaxBodySize: "16mb",
  },
};

export default nextConfig;
