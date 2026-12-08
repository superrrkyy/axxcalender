import { defineConfig } from 'vite';

const isGitHubPages = process.env.GITHUB_PAGES === 'true';
const siteUrl = (
  process.env.VITE_SITE_URL || (isGitHubPages ? 'https://superrrkyy.github.io/axxcalender' : '')
).replace(/\/+$/, '');

export default defineConfig({
  // Project pages live under /axxcalender/; root/custom domains use '/'.
  // Runtime URLs in src/main.js derive from import.meta.env.BASE_URL,
  // and the service worker resolves paths against its scope, so both
  // deployments work without further changes.
  base: isGitHubPages ? '/axxcalender/' : '/',
  plugins: [
    {
      name: 'site-metadata',
      transformIndexHtml: {
        order: 'pre',
        handler(html) {
          if (siteUrl) return html.replaceAll('__SITE_URL__', siteUrl);
          // Do not publish canonical/social URLs pointing at the wrong host.
          return html.replace(
            /^\s*<(?:link rel="canonical"|meta property="og:url"|meta property="og:image"|meta name="twitter:image")[^>]*\/>\s*$/gm,
            '',
          );
        },
      },
    },
  ],
  server: { host: '0.0.0.0', allowedHosts: ['.e2b.app'] },
  preview: { host: '0.0.0.0', allowedHosts: ['.e2b.app'] },
});
