import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';
import preact from '@preact/preset-vite';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';

/**
 * Fills the service-worker template (public/sw.js) with the list of built files
 * and a content hash, so a new deploy gets a new cache and old ones are dropped.
 * URLs are relative to the SW scope, which keeps the app working under any
 * sub-path (e.g. /stockroom/ on GitHub Pages).
 */
function precacheManifest(): Plugin {
  let outDir = 'dist';
  return {
    name: 'stockroom-precache',
    apply: 'build',
    configResolved(cfg) {
      outDir = cfg.build.outDir;
    },
    closeBundle() {
      const files: string[] = [];
      const walk = (dir: string) => {
        for (const name of readdirSync(dir)) {
          const full = join(dir, name);
          if (statSync(full).isDirectory()) walk(full);
          else files.push(relative(outDir, full).split('\\').join('/'));
        }
      };
      walk(outDir);
      const list = files.filter((f) => f !== 'sw.js' && !f.endsWith('.map')).sort();
      const hash = createHash('sha256');
      for (const f of list) hash.update(f).update(readFileSync(join(outDir, f)));
      const version = hash.digest('hex').slice(0, 12);
      const swPath = join(outDir, 'sw.js');
      const sw = readFileSync(swPath, 'utf8')
        .replace("'__VERSION__'", `'${version}'`)
        .replace('"__PRECACHE__"', JSON.stringify(['./', ...list]));
      writeFileSync(swPath, sw);
    },
  };
}

export default defineConfig({
  base: process.env.VITE_BASE ?? './',
  plugins: [preact(), precacheManifest()],
  build: { target: 'es2022', sourcemap: false },
  test: {
    include: ['tests/unit/**/*.test.ts'],
    environment: 'node',
  },
});
