import { defineConfig, loadEnv } from 'vite'
import { prepareMedicines } from './scripts/medicines.mjs'
import { projectSettings } from './scripts/supabase-config.mjs'
import react from '@vitejs/plugin-react'
import tailwind from '@tailwindcss/vite'
export default defineConfig(async ({ mode, command }) => {
  const registerSource = prepareMedicines()
  const local = command === 'serve' && mode === 'localpilot'
  const env = loadEnv(mode, process.cwd(), 'VITE_')
  if (!local && (env.VITE_SUPABASE_URL || env.VITE_SUPABASE_PUBLISHABLE_KEY)) {
    projectSettings(env)
  }
  return {
    worker: { format: 'es' as const },
    build: { assetsInlineLimit: 0 },
    cacheDir: process.env.CLINIC_E2E
      ? 'node_modules/.vite-tests'
      : local
        ? 'node_modules/.vite'
        : 'node_modules/.vite-supabase',
    plugins: [react(), tailwind(), ...(local ? [(await import('./scripts/pilot.mjs')).pilot()] : [])],
    define: {
      __REGISTER_SOURCE__: JSON.stringify(registerSource),
      __BUILD__: JSON.stringify(process.env.COMMIT_REF?.slice(0, 12) || 'local-dev'),
      __LOCAL__: JSON.stringify(local),
    },
    server: {
      host: '127.0.0.1',
      // Keep the in-memory pilot session intact while test artifacts are written.
      ...(local && process.env.CLINIC_E2E ? { watch: null, hmr: false as const } : {}),
      fs: { deny: ['.env', '.env.*', '**/.local/**', '**/.git/**', '**/*.pem', '**/*.crt'] },
    },
  }
})
