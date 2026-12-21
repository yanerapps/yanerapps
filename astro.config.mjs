// @ts-check
import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';
import svelte from '@astrojs/svelte';

export default defineConfig({
  site: 'https://yanerapps.com',
  trailingSlash: 'never',
  build: { format: 'file' },
  // Astro's compressor drops the space where a line break comes before an inline element.
  compressHTML: false,
  // Every route link is a different route, so the landing page stays out of the sitemap (it is also noindex).
  integrations: [sitemap({ filter: (page) => !page.endsWith('/gps-go/route') }), svelte()],
  vite: {
    // three is only reached through a dynamic import, so pre-bundle it up front for the dev server.
    optimizeDeps: { include: ['three', 'three/webgpu', 'three/tsl'] },
  },
});
