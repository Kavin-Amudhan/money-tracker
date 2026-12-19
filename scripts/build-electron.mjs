import esbuild from 'esbuild';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

const isWatch = process.argv.includes('--watch');

/** @type {import('esbuild').BuildOptions} */
const mainOptions = {
  entryPoints: [path.join(rootDir, 'electron', 'main.ts')],
  outfile: path.join(rootDir, 'dist-electron', 'main.cjs'),
  platform: 'node',
  format: 'cjs',
  target: 'node20',
  bundle: true,
  external: ['electron', 'sql.js'],
  sourcemap: true,
  logLevel: 'info',
};

/** @type {import('esbuild').BuildOptions} */
const preloadOptions = {
  entryPoints: [path.join(rootDir, 'electron', 'preload.ts')],
  outfile: path.join(rootDir, 'dist-electron', 'preload.cjs'),
  platform: 'node',
  format: 'cjs',
  target: 'node20',
  bundle: true,
  external: ['electron'],
  sourcemap: true,
  logLevel: 'info',
};

export async function buildElectron() {
  if (isWatch) {
    const [mainCtx, preloadCtx] = await Promise.all([
      esbuild.context(mainOptions),
      esbuild.context(preloadOptions),
    ]);
    await Promise.all([mainCtx.watch(), preloadCtx.watch()]);
    return { mainCtx, preloadCtx };
  }

  await Promise.all([esbuild.build(mainOptions), esbuild.build(preloadOptions)]);
  return null;
}

const isDirectRun =
  process.platform === 'win32'
    ? path.resolve(process.argv[1] || '').toLowerCase() === fileURLToPath(import.meta.url).toLowerCase()
    : path.resolve(process.argv[1] || '') === fileURLToPath(import.meta.url);

if (isDirectRun) {
  buildElectron().catch((err) => {
    console.error('[build-electron] Failed:', err);
    process.exit(1);
  });
}
