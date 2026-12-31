import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { JSDOM, VirtualConsole } from 'jsdom';

const LANG_FILES = {
  zhUrl: 'lang-zh-Hans.js',
  enUrl: 'lang-en.js',
  jaUrl: 'lang-ja.js'
};

export function sha256(data) {
  return createHash('sha256').update(data).digest('hex');
}

export function readManifest(cacheDir) {
  const file = path.join(cacheDir, 'manifest.json');
  if (!fs.existsSync(file)) throw new Error(`Missing cache manifest: ${file}`);
  const manifest = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!manifest.build || !manifest.appUrl || !manifest.sha256) {
    throw new Error('Incomplete cache manifest (build, appUrl and sha256 are required)');
  }
  return manifest;
}

// Verify app.js and every cached language pack against the manifest digests.
export function verifyCache(cacheDir) {
  const manifest = readManifest(cacheDir);
  const appPath = path.join(cacheDir, 'app.js');
  if (!fs.existsSync(appPath)) throw new Error(`Missing cached bundle: ${appPath}`);
  const appSrc = fs.readFileSync(appPath, 'utf8');
  const digest = sha256(appSrc);
  if (digest !== manifest.sha256) {
    throw new Error(`Reference SHA-256 mismatch: expected ${manifest.sha256}, got ${digest}`);
  }
  const expectedAppUrl = `https://pokecatch-online.app/bundle/app.${digest.slice(0, 10)}.js`;
  if (manifest.appUrl !== expectedAppUrl) {
    throw new Error(`Reference manifest appUrl mismatch: expected ${expectedAppUrl}, got ${manifest.appUrl}`);
  }
  const langs = [];
  for (const [key, name] of Object.entries(LANG_FILES)) {
    const url = manifest[key];
    if (!url) continue;
    const file = path.join(cacheDir, name);
    if (!fs.existsSync(file)) throw new Error(`Missing cached language pack: ${file}`);
    const langDigest = sha256(fs.readFileSync(file));
    const expected = `https://pokecatch-online.app/bundle/${name.slice(0, -3)}.${langDigest.slice(0, 10)}.js`;
    if (url !== expected) {
      throw new Error(`Language pack mismatch for ${name}: expected ${expected}, got ${url}`);
    }
    langs.push({ key, name, file });
  }
  if (!langs.some((l) => l.key === 'zhUrl')) throw new Error('Cache manifest is missing zhUrl');
  return { manifest, digest, appSrc, langs };
}

function makeCanvasContext() {
  return new Proxy({}, {
    get(target, key) {
      if (key === 'canvas') return { width: 300, height: 150 };
      if (key === 'measureText') return () => ({ width: 0 });
      if (key === 'getImageData') return () => ({ data: new Uint8ClampedArray(4) });
      if (key === 'createLinearGradient' || key === 'createRadialGradient') return () => ({ addColorStop() {} });
      if (key === 'createPattern') return () => ({});
      if (typeof key === 'symbol') return undefined;
      return () => {};
    },
    set() {
      return true;
    }
  });
}

function installStubs(window, ctx) {
  window.HTMLCanvasElement.prototype.getContext = () => ctx;
  window.matchMedia = window.matchMedia || (() => ({
    matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}
  }));
  window.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
  window.IntersectionObserver = class { observe() {} unobserve() {} disconnect() {} };
  window.fetch = () => Promise.reject(new Error('offline'));
  window.navigator.serviceWorker = {
    register: () => Promise.reject(new Error('service worker unavailable')),
    addEventListener() {}
  };
  window.indexedDB = undefined;
  window.Audio = window.Audio || class { play() { return Promise.resolve(); } pause() {} addEventListener() {} };
  window.AudioContext = class {
    createGain() { return { connect() {}, gain: { value: 0 } }; }
    createOscillator() { return { connect() {}, start() {}, stop() {}, frequency: { value: 0 } }; }
    get destination() { return {}; }
  };
  window.DOMMatrix = window.DOMMatrix || class { constructor() {} };
  window.Path2D = window.Path2D || class { constructor() {} };
  window.ImageBitmap = window.ImageBitmap || class { constructor() {} };
  window.OffscreenCanvas = window.OffscreenCanvas || class {
    constructor() { return new window.HTMLCanvasElement(); }
    getContext() { return ctx; }
  };
  window.MessageChannel = class {
    constructor() {
      let p1, p2;
      const make = () => {
        const port = {
          onmessage: null,
          _listeners: [],
          addEventListener(type, fn) { if (type === 'message') port._listeners.push(fn); },
          removeEventListener(type, fn) { port._listeners = port._listeners.filter((x) => x !== fn); },
          start() {},
          close() {},
          postMessage(data) {
            const peer = port === p1 ? p2 : p1;
            setTimeout(() => {
              const event = { data };
              peer.onmessage?.(event);
              peer._listeners.forEach((fn) => fn(event));
            }, 0);
          }
        };
        return port;
      };
      p1 = make();
      p2 = make();
      this.port1 = p1;
      this.port2 = p2;
    }
  };
  if (window.document && !window.document.getAnimations) {
    window.document.getAnimations = () => [];
  }
  if (window.Element && !window.Element.prototype.__pkAnimatePatched) {
    window.Element.prototype.animate = () => ({
      finished: Promise.resolve(),
      cancel() {},
      playState: 'finished',
      effect: null
    });
    window.Element.prototype.__pkAnimatePatched = true;
  }
}

// Capture the game's module proxy (its get trap answers "__seal") without
// relying on minified variable names, which change between builds.
const PROXY_BOOTSTRAP = `(() => {
  const RealProxy = Proxy;
  const WrappedProxy = new RealProxy(RealProxy, {
    construct(target, args) {
      const proxy = Reflect.construct(target, args, target);
      try {
        const targetObj = args[0];
        const handler = args[1];
        if (targetObj && Object.getPrototypeOf(targetObj) === null &&
            handler && typeof handler.get === 'function' &&
            handler.get(targetObj, '__seal') !== undefined) {
          globalThis.__PK__ = proxy;
        }
      } catch {}
      return proxy;
    }
  });
  globalThis.Proxy = WrappedProxy;
})();`;

// Load the cached game bundle inside jsdom and expose its module proxy.
export function loadGame({ cacheDir, quiet = true } = {}) {
  const { manifest, appSrc, langs } = verifyCache(cacheDir);

  const virtualConsole = new VirtualConsole();
  if (!quiet) {
    virtualConsole.on('jsdomError', (e) => console.error('[jsdom]', String(e.message).slice(0, 300)));
    virtualConsole.on('error', (...args) => console.error('[console]', ...args.map((x) => String(x).slice(0, 300))));
  }

  const dom = new JSDOM(
    '<!doctype html><html><head></head><body><div id="toasts"></div><div id="modal-root"></div></body></html>',
    {
      // The bundle skips its deep-freeze hardening on localhost, which keeps
      // CONFIG and other module data mutable for the guide scripts.
      url: 'http://localhost/',
      runScripts: 'dangerously',
      pretendToBeVisual: true,
      virtualConsole
    }
  );
  const window = dom.window;
  installStubs(window, makeCanvasContext());

  const boot = manifest.boot || {};
  window.LANG_PICK = {
    pref: manifest.lang || 'zh-Hans',
    lang: manifest.lang || 'zh-Hans',
    LANGS: ['fr', 'en', 'zh-Hans', 'zh-Hant', 'ja']
  };
  window.CDN = boot.cdn || 'https://pokecatch-online.app/';
  window.BUILD = manifest.build;
  window.ONLINE = boot.online ?? 100;
  window.SPREAD = boot.spread ?? 15;
  window.LEAVE = boot.leave ?? 100;
  window.PUSHC = boot.pushc ?? 100;
  window.PARTSX = boot.partsx ?? 100;
  window.LOOTZ = boot.lootz ?? 0;

  for (const lang of langs) {
    window.eval(fs.readFileSync(lang.file, 'utf8'));
  }

  window.eval(PROXY_BOOTSTRAP);
  window.eval(appSrc);
  const PK = window.__PK__;
  if (!PK || !PK.Game || !PK.CONFIG) throw new Error('Game bundle did not expose its modules');
  return { PK, window, dom, manifest };
}

export function closeGame(game) {
  try {
    game.dom.window.close();
  } catch {}
}

// Build the `g` facade expected by the guide scripts from the game module proxy.
export function createFacade(PK, window) {
  const overrides = {
    BUILD: window.BUILD,
    I18N: window.I18N || {},
    I18N_DATA: window.I18N_DATA || {},
    LANG: window.LANG_PICK?.lang || 'zh-Hans'
  };
  return new Proxy(PK, {
    get(target, key) {
      if (Object.prototype.hasOwnProperty.call(overrides, key)) return overrides[key];
      return target[key];
    },
    has(target, key) {
      return Object.prototype.hasOwnProperty.call(overrides, key) || key in target;
    }
  });
}
