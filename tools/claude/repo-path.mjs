/**
 * Where a Claude Code hook may act: inside this repo, nowhere else.
 *
 * A hook runs with the user's rights, so its own code is the only thing that
 * keeps it out of the rest of the computer. Every hook that reads or writes a
 * file it is handed asks `repoFile()` first and from then on uses only the
 * path it returns.
 */
import { existsSync, realpathSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** Folders inside the repo that hooks never touch. */
const OFF_LIMITS = new Set(['.git', 'node_modules']);

/**
 * The repo root, two folders up from this file. Not CLAUDE_PROJECT_DIR: in Git
 * Bash on Windows that can come as /d/..., which Node reads as D:\d\...
 */
export function repoRoot() {
  return path.resolve(fileURLToPath(import.meta.url), '../../..');
}

/**
 * The check on the path text alone, before anything on disk is looked at, so a
 * path elsewhere is turned down without even reading its folders (a network
 * path would otherwise open a connection). `p` is `node:path` or one of its
 * flavours, so the Windows cases can be tested on any system.
 *
 * Only absolute, plain paths: no relative ones (they would mean something
 * different to each tool that resolves them), no `\\server\share` or `\\?\`.
 * On Windows, `relative()` between two drives returns an absolute path rather
 * than one starting with `..`; that case is outside too.
 */
export function isLexicallyInside(file, root, p = path) {
  if (typeof file !== 'string' || file === '' || !p.isAbsolute(file)) return false;
  if (file.startsWith('\\\\') || file.startsWith('//')) return false;
  const rel = p.relative(root, p.resolve(file));
  if (rel === '' || p.isAbsolute(rel) || rel === '..' || rel.startsWith(`..${p.sep}`)) return false;
  return !rel.split(p.sep).some(part => OFF_LIMITS.has(part.toLowerCase()));
}

/**
 * The real path of `file` if a hook may read and write it, otherwise null.
 *
 * - the path text must be inside the repo (`isLexicallyInside`);
 * - then the real location must be too, so a symlink or junction inside the
 *   repo that points elsewhere counts as elsewhere;
 * - an existing file must be a plain file with a single name: a hard link
 *   shares its content with a name that may be outside the repo, and no path
 *   check can see that.
 */
export function repoFile(file, root = repoRoot()) {
  if (!isLexicallyInside(file, root)) return null;
  const realRoot = realpathSync.native(root);
  const realFile = realPath(path.resolve(file));
  if (!isLexicallyInside(realFile, realRoot)) return null;
  if (existsSync(realFile)) {
    const stats = statSync(realFile);
    if (!stats.isFile() || stats.nlink > 1) return null;
  }
  return realFile;
}

export function isInsideRepo(file, root = repoRoot()) {
  return repoFile(file, root) !== null;
}

/** The real path of a file that may not exist yet: its nearest existing folder, resolved, plus the rest. */
function realPath(file) {
  const rest = [];
  let current = file;
  while (!existsSync(current)) {
    const parent = path.dirname(current);
    if (parent === current) return file;
    rest.unshift(path.basename(current));
    current = parent;
  }
  return path.join(realpathSync.native(current), ...rest);
}
