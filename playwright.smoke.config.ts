import { defineConfig } from '@playwright/test'

/**
 * Smoke test for the web demo (`npm run test:smoke`): opens every module twice, once on the Vite
 * dev server (so React development warnings such as missing list keys are caught) and once on the
 * built demo as deployed to GitHub Pages. On Windows it uses the installed Microsoft Edge, so no
 * browser download is needed; elsewhere run `npx playwright install chromium` first.
 */
const channel = process.env.PLAYWRIGHT_CHANNEL || (process.platform === 'win32' ? 'msedge' : undefined)

export default defineConfig({
  testDir: './tests/smoke',
  timeout: 240000,
  workers: 1,
  reporter: 'list',
  use: { channel, viewport: { width: 1366, height: 860 } },
  projects: [
    { name: 'dev', use: { baseURL: 'http://localhost:4175/web.html' } },
    { name: 'built', use: { baseURL: 'http://localhost:4174/' } }
  ],
  webServer: [
    { command: 'npx vite --config vite.web.config.ts --port 4175 --strictPort', url: 'http://localhost:4175/web.html', reuseExistingServer: false, timeout: 60000 },
    { command: 'npx vite preview --config vite.web.config.ts --port 4174 --strictPort', url: 'http://localhost:4174/', reuseExistingServer: false, timeout: 60000 }
  ]
})
