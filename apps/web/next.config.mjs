// Plain ESM JavaScript. It was a workaround on Hostinger (no native SWC there); on Amplify a next.config.ts would
// also work, but there's no need to change it. Amplify's adapter hooks into `next build` by itself, so no
// adapterPath here. The dev script loads the root .env.
/** @type {import("next").NextConfig} */
const config = {
  // The workspace packages ship TypeScript source (deployment.md).
  transpilePackages: ["@haunting/core", "@haunting/store"],
  // The PostgreSQL driver: keep it out of the server bundle.
  serverExternalPackages: ["pg"],
  poweredByHeader: false,
};

export default config;
