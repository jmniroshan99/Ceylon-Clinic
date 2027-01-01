import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwind from '@tailwindcss/vite'
export default defineConfig(async ({ mode, command }) => {
  const local = command === 'serve' && mode === 'localpilot'
  return {
    build: { assetsInlineLimit: 0 },
    cacheDir: process.env.CLINIC_E2E ? 'node_modules/.vite-tests' : 'node_modules/.vite',
    plugins: [react(), tailwind(), ...(local ? [(await import('./scripts/pilot.mjs')).pilot()] : [])],
    define: {
      __BUILD__: JSON.stringify(process.env.COMMIT_REF?.slice(0, 12) || 'local-dev'),
      __LOCAL__: JSON.stringify(local),
    },
    server: {
      host: '127.0.0.1',
      fs: { deny: ['.env', '.env.*', '**/.local/**', '**/.git/**', '**/*.pem', '**/*.crt'] },
    },
  }
})
