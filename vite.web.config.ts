/**
 * Builds the browser demo of LedgerDesk UK for GitHub Pages (npm run build:web).
 * It uses the same React screens as the desktop app with a browser-only backend.
 */
import { resolve } from 'node:path'
import { existsSync, readFileSync, realpathSync, renameSync } from 'node:fs'
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// Resolve the real folder path (not a mapped drive letter) so Vite can name the built page.
const dir = realpathSync.native(__dirname)
const pkg = JSON.parse(readFileSync(resolve(dir, 'package.json'), 'utf8')) as { version: string }

/** Publish web.html as index.html so GitHub Pages serves it at the site root. */
function renameToIndex(): Plugin {
  return {
    name: 'ledgerdesk-web-index',
    apply: 'build',
    closeBundle() {
      const from = resolve(dir, 'dist-web/web.html')
      if (existsSync(from)) renameSync(from, resolve(dir, 'dist-web/index.html'))
    }
  }
}

export default defineConfig({
  root: resolve(dir, 'src/renderer'),
  base: './',
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  resolve: {
    alias: {
      '@shared': resolve(dir, 'src/shared'),
      '@renderer': resolve(dir, 'src/renderer/src')
    }
  },
  plugins: [react(), tailwindcss(), renameToIndex()],
  build: {
    outDir: resolve(dir, 'dist-web'),
    emptyOutDir: true,
    rollupOptions: { input: resolve(dir, 'src/renderer/web.html') }
  },
  server: { open: '/web.html' }
})
