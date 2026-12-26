import type { NextConfig } from "next";

// Production is a static export served by FastAPI. In development, /api is
// proxied to a backend on port 8000 (compression off, or it would buffer the stream).
const config: NextConfig =
  process.env.NODE_ENV === "development"
    ? {
        compress: false,
        rewrites: async () => [
          { source: "/api/:path*", destination: "http://127.0.0.1:8000/api/:path*" },
        ],
      }
    : { output: "export" };

export default config;
