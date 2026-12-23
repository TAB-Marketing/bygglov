import type { NextConfig } from "next";

const config: NextConfig = {
  serverExternalPackages: ["@electric-sql/pglite", "pdfjs-dist", "pg"],
  outputFileTracingIncludes: { "/**": ["./supabase/migrations/*.sql", "./.db-template.tar.gz", "./.demo-template.tar.gz", "./node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs"] },
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          // Signeringslänkar innehåller en hemlig token som inte får läcka via Referer.
          { key: "Referrer-Policy", value: "same-origin" },
        ],
      },
    ];
  },
};

export default config;
