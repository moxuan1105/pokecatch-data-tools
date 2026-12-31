import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadGame, readManifest, createFacade, closeGame } from '../../src/game.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_CACHE_DIR = path.resolve(__dirname, '..', '..', 'cache');

function resolveCacheDir(cacheDir) {
  return cacheDir || process.env.POKECATCH_CACHE_DIR || DEFAULT_CACHE_DIR;
}

export function getCacheManifest(cacheDir) {
  return readManifest(resolveCacheDir(cacheDir));
}

// Minimal offline engine adapter: exposes the real game modules (via jsdom) to
// the guide scripts. Battle simulation is intentionally not implemented.
export async function createEngine({ cacheDir, ...options } = {}) {
  const dir = resolveCacheDir(cacheDir);
  const game = loadGame({ cacheDir: dir });
  const g = createFacade(game.PK, game.window);
  const manifest = game.manifest;
  return {
    g,
    manifest,
    cacheDir: dir,
    window: game.window,
    options,
    close: () => closeGame(game),
    runOnce() {
      throw new Error('Battle simulation is not available in the data-tools engine adapter');
    },
    setSeed() {
      throw new Error('Battle simulation is not available in the data-tools engine adapter');
    },
    getMonName(id) {
      return g.Game?.DEX?.[id]?.name ?? g.POKEDEX?.find((p) => p.id === id)?.name ?? `#${id}`;
    }
  };
}

export function setChapterRaidTrialProfile() {}
