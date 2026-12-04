/// <reference types='vitest' />
import { defineConfig } from 'vitest/config'

export default defineConfig(() => ({
  root: import.meta.dirname,
  cacheDir: './node_modules/.vite/update-tack-pins-lock-action',
  plugins: [],
  // Uncomment this if you are using workers.
  // worker: {
  //  plugins: [],
  // },
  test: {
    name: 'update-tack-pins-lock-action',
    watch: false,
    globals: false,
    environment: 'node',
    include: ['tests/**/*.spec.ts', 'scripts/**/*.test.ts'],
    reporters: ['default'],
    coverage: {
      enabled: true,
      reportsDirectory: './coverage',
      provider: 'istanbul' as const,
      reporter: ['text', 'html', 'json-summary']
    }
  }
}))
