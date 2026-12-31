# pokecatch-data-tools

本地复现 `pokecatch-online-guide` 的 `scripts/sync-data.mjs` 所依赖的父级工作区目录：

- `../cache/app.js` + `manifest.json` + 语言包（从 `https://pokecatch-online.app/boot.js` 下载并校验 SHA-256）
- `../data/meta.json` + `../data/raw/*.json`（在 jsdom 中加载游戏包后提取）
- `../../sim/core/engine.mjs`（兼容适配层，向攻略站脚本暴露真实游戏模块）

本工具只负责生成**参考数据**（`--reference-only`），不包含战斗模拟引擎。

## 目录结构

```
pokecatch-data-tools/
├── src/
│   ├── cli.mjs        # 命令行入口（fetch / extract / link / verify / sync / all）
│   ├── download.mjs   # 下载 boot.js、app.js、语言包，写入 cache/manifest.json
│   ├── extract.mjs    # 提取 data/raw/*.json 与 data/meta.json
│   ├── game.mjs       # jsdom 加载器 + 模块 Proxy 捕获 + 缓存校验
│   ├── link.mjs       # 把 cache/ data/ sim/ 链接到工作区根目录
│   └── paths.mjs      # 路径解析
├── sim/core/engine.mjs # 攻略站 scripts 引用的引擎适配层
├── cache/             # 生成物（已 gitignore）
├── data/              # 生成物（已 gitignore）
└── package.json
```

默认工作区结构（与攻略站脚本的相对路径一致）：

```
workspace/
├── pokecatch-data-tools/        # 本项目
├── pokecatch-online-guide-main/ # 攻略站仓库
├── cache  -> pokecatch-data-tools/cache
├── data   -> pokecatch-data-tools/data
└── sim    -> pokecatch-data-tools/sim
```

## 环境要求

- Node.js >= 22
- 攻略站仓库位于本项目的同级目录（或通过 `POKECATCH_GUIDE_DIR` / `--guide` 指定）

## 快速开始

```bash
npm install
npm run fetch      # 下载最新游戏包与语言包到 cache/
npm run extract    # 提取 data/raw/*.json 与 data/meta.json
npm run link       # 在工作区根目录创建 cache / data / sim 链接（Windows 为 junction）
npm run sync       # 运行攻略站 node scripts/sync-data.mjs --reference-only
```

也可以一步完成：

```bash
npm run all
```

## 命令

| 命令 | 说明 |
| --- | --- |
| `npm run fetch` | 拉取 `boot.js`，解析 `BUILD`、app 包和语言包地址，下载并校验摘要，写 `cache/manifest.json` |
| `npm run extract` | 用 jsdom 加载 `cache/app.js`，导出 9 个 `data/raw/*.json` 和 `data/meta.json` |
| `npm run link` | 在工作区根目录创建/更新 `cache`、`data`、`sim` 的目录链接 |
| `npm run verify` | 校验缓存摘要、语言包摘要，以及 `data/meta.json` 与缓存版本是否一致 |
| `npm run sync` | 执行攻略站的 `scripts/sync-data.mjs --reference-only` |
| `npm run all` | 依次执行 `fetch` → `extract` → `link` → `sync` |

透传攻略站参数（例如 `--preserve-rankings`）：

```bash
npm run sync -- --preserve-rankings
```

### 选项与环境变量

| 选项 | 环境变量 | 默认值 |
| --- | --- | --- |
| `--url <base>` | — | `https://pokecatch-online.app/` |
| `--workspace <dir>` | `POKECATCH_WORKSPACE` | 本项目上级目录 |
| `--guide <dir>` | `POKECATCH_GUIDE_DIR` | `<workspace>/pokecatch-online-guide-main` |
| `--cache <dir>` | `POKECATCH_CACHE_DIR` | 本项目 `cache/` |
| `--data <dir>` | `POKECATCH_DATA_DIR` | 本项目 `data/` |

## 提取内容

`data/raw/` 下的文件与 `sync-data.mjs` 的消费字段对齐：

| 文件 | 来源 |
| --- | --- |
| `pokedex.json` | `POKEDEX` + `FORMS.LIST` + `BASE_EXP` + `Game.learnAllOf` + 中文图鉴文本 |
| `items.json` | `ITEM_NAMES` + `I18N_DATA.en.items` |
| `types.json` | `TYPES` |
| `moves.json` | `MOVES` + `I18N_DATA.en.moves` |
| `evolutions.json` | `EVOLUTIONS` + `ITEM_NAMES` |
| `legend_zones.json` | `LegendZones.ZONES` |
| `story.json` | `STORY` |
| `config.json` | `CONFIG` |
| `i18n_zh_hans.json` | `window.I18N['zh-Hans']` |

`data/meta.json` 记录 `gameVersion`、`build`、`extractedAt` 与 `sources.appUrl`，供 `sync-data.mjs` 校验版本一致性。

## 工作原理与限制

- **加载方式**：`app.js` 在 jsdom 中以 `http://localhost/` 打开，跳过游戏包在非 localhost 下的深冻结（这样 `CONFIG` 等数据可被攻略站脚本修改）；通过包装 `Proxy` 构造函数捕获模块表（其 `get` 陷阱响应 `__seal`），不依赖随构建变化的压缩变量名。
- **适配层**：`sim/core/engine.mjs` 导出 `createEngine` / `getCacheManifest` / `setChapterRaidTrialProfile`，`g` 为游戏模块代理；`runOnce` / `setSeed` 直接抛错，**不提供战斗模拟**。
- **rankings**：`../data/rankings/*.json` 是模拟产出，本工具不生成；`--reference-only` 会跳过它们，`--preserve-rankings` 或完整同步需要你自备这 5 个文件。
- **新版本游戏**：攻略站脚本对每个构建有白名单校验（`scripts/reference-build.mjs`、`scripts/reference-special.mjs` 的交易市场快照）。如果游戏更新但攻略站尚未登记新构建，`sync` 会在交易来源校验处报错，需要先在攻略站仓库补充对应版本/构建/SHA-256 与交易规则快照。
  - 例如 0.6.401（`facbf5cb7b`）的 `CONFIG.WORLD_TRADE`、`ONLINE_TRADE` 与 0.6.351 完全一致，但攻略站当前 `reference-special.mjs` 只登记到 0.6.351，因此 `sync` 会在 `checkTradeSource` 处停止；`fetch` / `extract` / `verify` 均正常。
- **回归验证**：用 0.6.351（`ab134b0fa7`）缓存运行 `--reference-only`，生成的 `pokemon-index.json`、`honey-tree.json`、`friend-safari.json`、`pokedex-grid.json`、`pokedex-full.json`、`casino.json` 与攻略站仓库现有数据逐字节一致，`mega-guide.json` 仅 `generatedAt` 时间戳不同。
