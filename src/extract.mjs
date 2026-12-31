import fs from 'node:fs';
import path from 'node:path';
import { loadGame, closeGame } from './game.mjs';

function writeJson(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(data) + '\n', 'utf8');
  const kb = (fs.statSync(file).size / 1024).toFixed(1);
  console.log(`  ✓ ${path.basename(file)} (${kb} KB)`);
}

function buildPokedex(PK, window) {
  const i18nZh = window.I18N?.['zh-Hans'] || {};
  const dataZh = window.I18N_DATA?.['zh-Hans'] || {};
  const formsById = new Map((PK.FORMS?.LIST || []).map((f) => [f.id, f]));
  const types = PK.TYPES || {};
  const baseExp = PK.BASE_EXP || {};
  const statsKeys = ['hp', 'atk', 'def', 'spa', 'spd', 'spe'];

  return PK.POKEDEX.map((p) => {
    const id = p.id;
    const num = p.num ?? id;
    const isForm = id !== num;
    const formEntry = formsById.get(id);
    const formFr = p.form || formEntry?.form || undefined;
    const formZh = formFr ? (i18nZh[formFr] ?? formFr) : undefined;

    let nameZh;
    if (!isForm) {
      nameZh = p.form
        ? `${dataZh.pokemon?.[num]?.[0] || p.name}（${formZh}）`
        : p.name;
    } else if (p.form) {
      nameZh = dataZh.pokemon?.[num]?.[0] || PK.POKEDEX.find((x) => x.id === num)?.name || p.name;
    } else {
      nameZh = p.name;
    }

    let formCondition;
    if (formEntry) {
      const condition = {};
      if (formEntry.weather) condition.weather = formEntry.weather;
      if (formEntry.season) condition.season = formEntry.season;
      if (formEntry.plate) condition.plate = formEntry.plate;
      if (formEntry.drive) {
        condition.drive = formEntry.drive;
        condition.techno = formEntry.techno;
      }
      if (formEntry.move) condition.move = formEntry.move;
      if (formEntry.moves) condition.moves = formEntry.moves;
      if (Object.keys(condition).length) formCondition = condition;
    }

    const learn = (PK.Game.learnAllOf({ id }) || []).map(([lv, key]) => [lv, key]);
    const stats = p.stats || Object.fromEntries(statsKeys.map((k) => [k, 0]));

    return {
      id,
      num,
      nameZh,
      ...(formZh ? { formZh } : {}),
      ...(formFr ? { formFr } : {}),
      types: p.types || [],
      typesZh: (p.types || []).map((t) => types[t]?.fr || t),
      stats,
      bst: statsKeys.reduce((sum, k) => sum + (stats[k] || 0), 0),
      baseExp: baseExp[id] ?? baseExp[num] ?? 0,
      captureRate: p.captureRate ?? 45,
      legendary: Boolean(p.legendary),
      mythical: Boolean(p.mythical),
      ...(p.unique ? { unique: true } : {}),
      isForm,
      ...(PK.UNOWN?.isUnown?.(id) ? { isUnown: true } : {}),
      ...(formCondition ? { formCondition } : {}),
      height: p.height ?? 0,
      weight: p.weight ?? 0,
      genusZh: dataZh.pokemon?.[num]?.[1] || p.genus || '',
      flavorZh: dataZh.pokemon?.[num]?.[2] ?? '',
      learn
    };
  });
}

function buildItems(PK, window) {
  const itemsEn = window.I18N_DATA?.en?.items || {};
  return Object.entries(PK.ITEM_NAMES || {}).map(([key, nameZh]) => ({
    key,
    nameZh,
    nameEn: itemsEn[key] || ''
  }));
}

function buildTypes(PK) {
  const types = {};
  for (const [key, value] of Object.entries(PK.TYPES || {})) {
    types[key] = { zh: value.fr || key, fr: value.fr || key, color: value.color || '' };
  }
  return { types };
}

function buildMoves(PK, window) {
  const movesEn = window.I18N_DATA?.en?.moves || {};
  const types = PK.TYPES || {};
  return Object.entries(PK.MOVES || {}).map(([key, m]) => ({
    ...m,
    key,
    nameZh: m.name,
    nameEn: movesEn[key] || '',
    typeZh: types[m.type]?.fr || m.type
  }));
}

function buildEvolutions(PK) {
  const list = [];
  const sources = Object.keys(PK.EVOLUTIONS || {})
    .map(Number)
    .filter((n) => Number.isFinite(n))
    .sort((a, b) => a - b);
  for (const fromId of sources) {
    for (const edge of PK.EVOLUTIONS[fromId] || []) {
      const row = { fromId, toId: edge.to };
      if (edge.level != null) row.level = edge.level;
      if (edge.item) {
        row.item = edge.item;
        const itemNameZh = PK.ITEM_NAMES?.[edge.item];
        if (itemNameZh) row.itemNameZh = itemNameZh;
      }
      if (edge.party != null) row.party = edge.party;
      if (edge.weather) row.weather = edge.weather;
      list.push(row);
    }
  }
  return { list };
}

function buildLegendZones(PK) {
  const zones = JSON.parse(JSON.stringify(PK.LegendZones?.ZONES || []));
  return { ZONES: zones, ELITE_P: {} };
}

function buildStory(PK) {
  return JSON.parse(JSON.stringify(PK.STORY || {}));
}

function buildConfig(PK) {
  return JSON.parse(JSON.stringify(PK.CONFIG || {}));
}

export function extractData({ cacheDir, dataDir }) {
  console.log('Extracting game data from cached bundle...');
  const { PK, window, dom, manifest } = loadGame({ cacheDir });
  try {
    PK.Game.load();

    const rawDir = path.join(dataDir, 'raw');
    fs.mkdirSync(rawDir, { recursive: true });

    writeJson(path.join(rawDir, 'pokedex.json'), buildPokedex(PK, window));
    writeJson(path.join(rawDir, 'items.json'), buildItems(PK, window));
    writeJson(path.join(rawDir, 'types.json'), buildTypes(PK));
    writeJson(path.join(rawDir, 'moves.json'), buildMoves(PK, window));
    writeJson(path.join(rawDir, 'evolutions.json'), buildEvolutions(PK));
    writeJson(path.join(rawDir, 'legend_zones.json'), buildLegendZones(PK));
    writeJson(path.join(rawDir, 'story.json'), buildStory(PK));
    writeJson(path.join(rawDir, 'config.json'), buildConfig(PK));
    writeJson(path.join(rawDir, 'i18n_zh_hans.json'), { dict: window.I18N?.['zh-Hans'] || {} });

    const meta = {
      gameVersion: manifest.version,
      build: manifest.build,
      extractedAt: new Date().toISOString(),
      sources: {
        appUrl: manifest.appUrl,
        sha256: manifest.sha256,
        zhUrl: manifest.zhUrl,
        enUrl: manifest.enUrl,
        jaUrl: manifest.jaUrl
      }
    };
    writeJson(path.join(dataDir, 'meta.json'), meta);
    console.log(`Extracted ${manifest.version}/${manifest.build} → ${dataDir}`);
    return meta;
  } finally {
    closeGame({ dom });
  }
}
