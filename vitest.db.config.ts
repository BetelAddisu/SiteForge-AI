/** Tests that need a real Postgres (DATABASE_URL, migrated): `npm run test:db`. CI runs them in the database job. */
import { defineConfig } from 'vitest/config';
import path from 'path';

export default defineConfig({
  test: { environment: 'node', include: ['src/**/*.db-test.ts'], fileParallelism: false },
  resolve: { alias: { '@': path.resolve(__dirname, './src') } },
});
