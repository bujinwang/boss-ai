import { defineConfig } from 'tsup';

export default defineConfig({
  entry: ['src/server.ts', 'src/migrate.ts', 'src/seed.ts'],
  format: ['esm'],
  platform: 'node',
  target: 'node22',
  outDir: 'dist',
  clean: true,
  sourcemap: true,
  // The shared workspace is source-only TypeScript. Bundle it into the server
  // so the runtime image does not need a TS toolchain or the workspace source.
  noExternal: ['@bossai/shared'],
});
