import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const CACHE_DIR = process.env.POKECATCH_CACHE_DIR || path.join(PROJECT_ROOT, 'cache');
export const DATA_DIR = process.env.POKECATCH_DATA_DIR || path.join(PROJECT_ROOT, 'data');
export const SIM_DIR = path.join(PROJECT_ROOT, 'sim');
export const WORKSPACE_DIR = path.resolve(process.env.POKECATCH_WORKSPACE || path.join(PROJECT_ROOT, '..'));
export const GUIDE_DIR = path.resolve(process.env.POKECATCH_GUIDE_DIR || path.join(WORKSPACE_DIR, 'pokecatch-online-guide-main'));
