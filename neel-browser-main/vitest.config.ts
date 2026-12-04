import { defineConfig } from 'vitest/config';

export default defineConfig({
  define: {
    __NEEL_VERSION__: JSON.stringify('1.0.0'),
  },
  test: {
    environment: 'jsdom',
    include: ['tests/ui/**/*.test.{ts,tsx}'],
  },
});
