import { defineConfig } from '@playwright/test'
export default defineConfig({
  testDir: 'tests/browser',
  workers: 1,
  reporter: 'list',
  timeout: 18000,
  use: { baseURL: 'http://127.0.0.1:5187', viewport: { width: 1366, height: 768 }, channel: 'chromium' },
  webServer: {
    command: 'node node_modules/vite/bin/vite.js --mode localpilot --port 5187 --strictPort --bypass-lock',
    url: 'http://127.0.0.1:5187',
    env: { CLINIC_E2E: 'true' },
    reuseExistingServer: false,
  },
})
