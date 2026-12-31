import fs from 'node:fs';
import path from 'node:path';

const ITEMS = ['cache', 'data', 'sim'];

function isLink(file) {
  try {
    return fs.lstatSync(file).isSymbolicLink();
  } catch {
    return false;
  }
}

function sameTarget(link, target) {
  try {
    return fs.realpathSync(link) === fs.realpathSync(target);
  } catch {
    return false;
  }
}

// Expose this project's cache/, data/ and sim/ to the sibling guide checkout,
// whose scripts resolve ../cache, ../data and ../../sim from the workspace root.
export function linkWorkspace({ workspaceDir, projectRoot, log = console.log } = {}) {
  fs.mkdirSync(workspaceDir, { recursive: true });
  const type = process.platform === 'win32' ? 'junction' : 'dir';
  const results = [];
  for (const name of ITEMS) {
    const target = path.join(projectRoot, name);
    const link = path.join(workspaceDir, name);
    if (!fs.existsSync(target)) {
      fs.mkdirSync(target, { recursive: true });
    }
    let status;
    if (fs.existsSync(link) || isLink(link)) {
      if (isLink(link) && sameTarget(link, target)) {
        status = 'ok';
      } else if (isLink(link)) {
        fs.unlinkSync(link);
        fs.symlinkSync(target, link, type);
        status = 'relinked';
      } else {
        throw new Error(
          `${link} exists and is not a link. Remove it or move its contents into ${target}, then re-run link.`
        );
      }
    } else {
      fs.symlinkSync(target, link, type);
      status = 'linked';
    }
    log(`  ✓ ${link} -> ${target} (${status})`);
    results.push({ name, link, target, status });
  }
  return results;
}
