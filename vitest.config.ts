import { defineConfig } from 'vitest/config'
export default defineConfig({
  define: { __LOCAL__: 'false' },
  test: { include: ['tests/*.test.ts', 'tests/*.test.tsx'], environment: 'jsdom' },
})
