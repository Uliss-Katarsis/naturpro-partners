// @ts-check
import { defineConfig } from 'astro/config';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  // [УТОЧНИТИ: домен сайту] — потрібен для sitemap і Open Graph (задача №5)
  output: 'static',
  vite: {
    plugins: [tailwindcss()],
  },
});
