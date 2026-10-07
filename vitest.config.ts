import { defineConfig } from 'vitest/config'

// Pruebas de la lógica pura de src/core (sin React ni Firestore).
export default defineConfig({
  test: {
    include: ['src/**/*.test.ts'],
    environment: 'node',
  },
})
