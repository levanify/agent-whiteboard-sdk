import { defineConfig } from 'vitest/config'

/** The built page in a real browser: `pnpm test:page`. All other tests run from the root. */
export default defineConfig({ test: { include: ['e2e/*.test.ts'], testTimeout: 60_000 } })
