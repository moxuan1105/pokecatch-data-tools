import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { CACHE_DIR, DATA_DIR, GUIDE_DIR, PROJECT_ROOT, WORKSPACE_DIR } from './paths.mjs';
import { downloadGame } from './download.mjs';
import { extractData } from './extract.mjs';
import { verifyCache, readManifest } from './game.mjs';
import { linkWorkspace } from './link.mjs';

function parseArgs(argv) {
  const positional = [];
  const flags = {};
  const passthrough = [];
  let afterDoubleDash = false;
  for (const arg of argv) {
    if (afterDoubleDash) {
      passthrough.push(arg);
      continue;
    }
    if (arg === '--') {
      afterDoubleDash = true;
      continue;
    }
    if (arg.startsWith('--')) {
      const [key, ...rest] = arg.slice(2).split('=');
      const value = rest.length ? rest.join('=') : undefined;
      flags[key] = value === undefined ? true : value;
      continue;
    }
    positional.push(arg);
  }
  return { positional, flags, passthrough };
}

function verifyData(dataDir, manifest) {
  const metaPath = path.join(dataDir, 'meta.json');
  if (!fs.existsSync(metaPath)) throw new Error(`Missing extracted data: ${metaPath}`);
  const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
  if (meta.gameVersion !== manifest.version || meta.build !== manifest.build) {
    throw new Error(
      `Extracted data ${meta.gameVersion}/${meta.build} does not match cache ${manifest.version}/${manifest.build}. Run extract again.`
    );
  }
  if (meta.sources?.appUrl !== manifest.appUrl) {
    throw new Error('Extracted data appUrl does not match cache manifest. Run extract again.');
  }
  const rawDir = path.join(dataDir, 'raw');
  const required = [
    'pokedex.json', 'items.json', 'types.json', 'moves.json', 'evolutions.json',
    'legend_zones.json', 'story.json', 'config.json'
  ];
  for (const file of required) {
    if (!fs.existsSync(path.join(rawDir, file))) throw new Error(`Missing extracted file: ${path.join(rawDir, file)}`);
  }
  return meta;
}

function runGuideSync({ guideDir, cacheDir, args }) {
  const script = path.join(guideDir, 'scripts', 'sync-data.mjs');
  if (!fs.existsSync(script)) {
    throw new Error(`Guide sync script not found: ${script}. Set --guide <path> or POKECATCH_GUIDE_DIR.`);
  }
  console.log(`Running guide sync: node scripts/sync-data.mjs ${args.join(' ')}`);
  const res = spawnSync(process.execPath, [script, ...args], {
    cwd: guideDir,
    stdio: 'inherit',
    env: { ...process.env, POKECATCH_CACHE_DIR: cacheDir }
  });
  if (res.status !== 0) {
    process.exitCode = res.status ?? 1;
    throw new Error(`Guide sync failed with exit code ${res.status}`);
  }
}

async function main() {
  const { positional, flags, passthrough } = parseArgs(process.argv.slice(2));
  const command = positional[0] || 'all';
  const cacheDir = flags.cache ? path.resolve(flags.cache) : CACHE_DIR;
  const dataDir = flags.data ? path.resolve(flags.data) : DATA_DIR;
  const workspaceDir = flags.workspace ? path.resolve(flags.workspace) : WORKSPACE_DIR;
  const guideDir = flags.guide ? path.resolve(flags.guide) : GUIDE_DIR;

  if (command === 'fetch') {
    await downloadGame({ cacheDir, baseUrl: flags.url, log: console.log });
    return;
  }

  if (command === 'extract') {
    extractData({ cacheDir, dataDir });
    return;
  }

  if (command === 'link') {
    console.log('Linking workspace directories:');
    linkWorkspace({ workspaceDir, projectRoot: PROJECT_ROOT, log: console.log });
    return;
  }

  if (command === 'verify') {
    const { manifest, digest } = verifyCache(cacheDir);
    const meta = verifyData(dataDir, manifest);
    console.log(`✓ cache ${manifest.version}/${manifest.build} (${digest.slice(0, 12)}…)`);
    console.log(`✓ data  ${meta.gameVersion}/${meta.build} extracted ${meta.extractedAt}`);
    return;
  }

  if (command === 'sync') {
    const args = passthrough.length ? passthrough : ['--reference-only'];
    runGuideSync({ guideDir, cacheDir, args });
    return;
  }

  if (command === 'all') {
    await downloadGame({ cacheDir, baseUrl: flags.url, log: console.log });
    extractData({ cacheDir, dataDir });
    console.log('Linking workspace directories:');
    linkWorkspace({ workspaceDir, projectRoot: PROJECT_ROOT, log: console.log });
    const args = passthrough.length ? passthrough : ['--reference-only'];
    runGuideSync({ guideDir, cacheDir, args });
    return;
  }

  console.error(`Unknown command: ${command}`);
  console.error('Usage: node src/cli.mjs <fetch|extract|link|verify|sync|all> [options] [-- sync args]');
  process.exitCode = 1;
}

main().catch((err) => {
  console.error(err?.message || err);
  process.exitCode = 1;
});
