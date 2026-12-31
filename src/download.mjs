import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';

const DEFAULT_BASE_URL = 'https://pokecatch-online.app/';
const LANG_CODES = ['zh-Hans', 'en', 'ja'];
const LANG_MANIFEST_KEYS = { 'zh-Hans': 'zhUrl', en: 'enUrl', ja: 'jaUrl' };
const LANG_FILE_NAMES = { 'zh-Hans': 'lang-zh-Hans.js', en: 'lang-en.js', ja: 'lang-ja.js' };

function sha256(data) {
  return createHash('sha256').update(data).digest('hex');
}

async function fetchText(url) {
  const res = await fetch(url, {
    headers: { 'user-agent': 'Mozilla/5.0 (compatible; pokecatch-data-tools)' }
  });
  if (!res.ok) throw new Error(`GET ${url} failed: ${res.status} ${res.statusText}`);
  return res.text();
}

function resolveUrl(base, value) {
  return new URL(value, base).href;
}

function parseBoot(boot, base) {
  const build = boot.match(/window\.BUILD\s*=\s*"([^"]+)"/)?.[1];
  if (!build) throw new Error('boot.js: window.BUILD not found');
  const appRel = boot.match(/bundle\/(app\.[0-9a-f]{10}\.js)/)?.[1];
  if (!appRel) throw new Error('boot.js: app bundle URL not found');
  const appUrl = resolveUrl(base, `bundle/${appRel}`);

  const langFilesBlock = boot.match(/window\.LANG_FILES\s*=\s*\{([\s\S]*?)\}/)?.[1] || '';
  const langs = {};
  for (const code of LANG_CODES) {
    const re = new RegExp(`["']?${code}["']?\\s*:\\s*\\[\\s*"([^"]+)"`);
    const url = langFilesBlock.match(re)?.[1];
    if (url) langs[code] = resolveUrl(base, url);
  }
  if (!langs['zh-Hans']) throw new Error('boot.js: zh-Hans language pack URL not found');

  const num = (name) => {
    const m = boot.match(new RegExp(`window\\.${name}\\s*=\\s*(\\d+)`));
    return m ? Number(m[1]) : undefined;
  };
  const cdn = boot.match(/window\.CDN\s*=\s*"([^"]+)"/)?.[1];
  const bootValues = {
    cdn: cdn || base,
    online: num('ONLINE'),
    spread: num('SPREAD'),
    leave: num('LEAVE'),
    pushc: num('PUSHC'),
    partsx: num('PARTSX'),
    lootz: num('LOOTZ')
  };
  for (const key of Object.keys(bootValues)) {
    if (bootValues[key] === undefined) delete bootValues[key];
  }
  return { build, appUrl, langs, bootValues };
}

function parseVersion(appSrc) {
  const title = appSrc.match(/CHANGELOG\s*=\s*\[\s*\{\s*date\s*:\s*"[^"]*"\s*,\s*title\s*:\s*"([^"]+)"/)?.[1] || '';
  const version = title.match(/v(\d+(?:\.\d+)+)/)?.[1];
  if (!version) throw new Error('Cannot read game version from app bundle CHANGELOG');
  return version;
}

export async function downloadGame({ cacheDir, baseUrl = DEFAULT_BASE_URL, log = console.log } = {}) {
  const base = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
  log(`Fetching ${base}boot.js ...`);
  const boot = await fetchText(resolveUrl(base, 'boot.js'));
  const parsed = parseBoot(boot, base);
  log(`  build ${parsed.build}, app ${parsed.appUrl}`);

  fs.mkdirSync(cacheDir, { recursive: true });

  log('Downloading app bundle ...');
  const appSrc = await fetchText(parsed.appUrl);
  const appDigest = sha256(appSrc);
  const appName = new URL(parsed.appUrl).pathname.split('/').pop();
  if (!appName.endsWith(`.${appDigest.slice(0, 10)}.js`)) {
    throw new Error(`App bundle digest mismatch: file ${appName} does not match sha256 ${appDigest}`);
  }
  const version = parseVersion(appSrc);
  fs.writeFileSync(path.join(cacheDir, 'app.js'), appSrc, 'utf8');

  const manifest = {
    version,
    build: parsed.build,
    sha256: appDigest,
    appUrl: parsed.appUrl
  };

  for (const code of LANG_CODES) {
    const url = parsed.langs[code];
    if (!url) continue;
    const name = LANG_FILE_NAMES[code];
    log(`Downloading ${name} ...`);
    const langSrc = await fetchText(url);
    const langDigest = sha256(langSrc);
    const langName = new URL(url).pathname.split('/').pop();
    if (!langName.endsWith(`.${langDigest.slice(0, 10)}.js`)) {
      throw new Error(`Language pack digest mismatch: file ${langName} does not match sha256 ${langDigest}`);
    }
    fs.writeFileSync(path.join(cacheDir, name), langSrc, 'utf8');
    manifest[LANG_MANIFEST_KEYS[code]] = url;
  }

  manifest.lang = 'zh-Hans';
  manifest.boot = parsed.bootValues;
  manifest.fetchedAt = new Date().toISOString();
  fs.writeFileSync(path.join(cacheDir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n', 'utf8');

  log(`Cached game ${version} / ${parsed.build} → ${cacheDir}`);
  return manifest;
}
