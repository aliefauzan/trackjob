import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The round "N" button sits on top of the menu, and people run the app with `pnpm dev`.
  devIndicators: false,
  serverExternalPackages: ["playwright", "unpdf"],
  // Old addresses live on in Telegram messages, notes and bookmarks.
  redirects: async () => [
    { source: "/queue", destination: "/lamaran/kirim", permanent: false },
    { source: "/tracker", has: [{ type: "query", key: "view", value: "board" }], destination: "/lamaran", permanent: false },
    { source: "/tracker", destination: "/lamaran?view=list", permanent: false },
  ],
  experimental: {
    serverActions: { bodySizeLimit: "10mb" },
  },
};

export default nextConfig;
