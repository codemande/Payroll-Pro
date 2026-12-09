import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// Adds <link rel="preload"> for the two fonts every page uses (body text and headings, Latin letters), so the browser starts
// downloading them while it is still reading the page, not after it has downloaded and parsed the CSS that names them.
// File names contain a hash that changes per build, so they are looked up in the finished bundle.
function preloadFonts() {
  const wanted = [/inter-latin-wght-normal/, /playfair-display-latin-wght-normal/]
  return {
    name: 'preload-fonts',
    transformIndexHtml: {
      order: 'post',
      handler(html, ctx) {
        if (!ctx.bundle) return html // dev server
        const tags = Object.keys(ctx.bundle)
          .filter((file) => wanted.some((re) => re.test(file)))
          .map((file) => ({
            tag: 'link',
            attrs: { rel: 'preload', as: 'font', type: 'font/woff2', crossorigin: '', href: `/${file}` },
            injectTo: 'head',
          }))
        return { html, tags }
      },
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), preloadFonts()],
  build: {
    rolldownOptions: {
      output: {
        // React rarely changes between releases: keep it in its own file so returning visitors do not download it again
        // every time the app code changes.
        codeSplitting: {
          groups: [{ name: 'react-vendor', test: /node_modules[\\/](react|react-dom|scheduler|react-router|react-router-dom)[\\/]/ }],
        },
      },
    },
  },
})
