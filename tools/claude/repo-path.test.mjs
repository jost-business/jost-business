/**
 * The hooks act inside the repo only. These cases are the ways a path can
 * look inside and not be: another drive, `..`, a network path, a link
 * pointing out, a hard link sharing a file with the outside.
 *
 *   node --test tools/claude/
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { linkSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path, { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { isInsideRepo, isLexicallyInside, repoFile, repoRoot } from './repo-path.mjs';

const MESSY = 'export function f( a:number ){\n  let b = a\n  return b+1 }\n';
const hash = file => createHash('sha256').update(readFileSync(file)).digest('hex');

describe('isLexicallyInside, Windows paths (runs on every system)', () => {
  const root = 'D:\\projects\\jost-business';
  const inside = (file, p = path.win32) => isLexicallyInside(file, root, p);

  it('accepts a file inside the repo', () => assert.equal(inside('D:\\projects\\jost-business\\libs\\a\\x.ts'), true));
  it('ignores the case of the drive letter', () => assert.equal(inside('d:\\projects\\jost-business\\libs\\a\\x.ts'), true));
  it('refuses a file on another drive (the bug of 2026-12-13)', () => assert.equal(inside('C:\\Users\\someone\\.claude\\plans\\plan.md'), false));
  it('refuses a file next to the repo', () => assert.equal(inside('D:\\projects\\other\\x.ts'), false));
  it('refuses a path that climbs out with ..', () => assert.equal(inside('D:\\projects\\jost-business\\libs\\..\\..\\other\\x.ts'), false));
  it('refuses the repo root itself', () => assert.equal(inside(root), false));
  it('refuses relative paths', () => assert.equal(inside('libs\\a\\x.ts'), false));
  it('refuses network and device paths', () => {
    assert.equal(inside('\\\\server\\share\\x.ts'), false);
    assert.equal(inside('\\\\?\\D:\\projects\\jost-business\\libs\\a\\x.ts'), false);
    assert.equal(inside('\\\\.\\D:\\projects\\jost-business\\libs\\a\\x.ts'), false);
  });
  it('refuses .git and node_modules, in any case', () => {
    assert.equal(inside('D:\\projects\\jost-business\\.git\\config'), false);
    assert.equal(inside('D:\\projects\\jost-business\\.GIT\\config'), false);
    assert.equal(inside('D:\\projects\\jost-business\\libs\\NODE_MODULES\\x.js'), false);
  });
});

describe('repoFile, on disk', () => {
  let base;
  let root;
  let outside;

  before(() => {
    base = mkdtempSync(join(tmpdir(), 'repo-path-'));
    root = join(base, 'repo');
    outside = join(base, 'outside');
    mkdirSync(join(root, 'libs', 'a'), { recursive: true });
    mkdirSync(join(root, '.git'), { recursive: true });
    mkdirSync(join(root, 'node_modules', 'pkg'), { recursive: true });
    mkdirSync(outside, { recursive: true });
    writeFileSync(join(root, 'libs', 'a', 'x.ts'), '');
    writeFileSync(join(outside, 'secret.txt'), '');
    // A junction (Windows) or directory symlink inside the repo that leads out
    symlinkSync(outside, join(root, 'libs', 'escape'), 'junction');
    // A hard link: one file, one name inside the repo and one outside
    linkSync(join(outside, 'secret.txt'), join(root, 'libs', 'hard.ts'));
  });

  after(() => rmSync(base, { recursive: true, force: true }));

  it('returns the real path of a file inside the repo', () => {
    assert.ok(repoFile(join(root, 'libs', 'a', 'x.ts'), root)?.endsWith(join('libs', 'a', 'x.ts')));
  });

  it('accepts a file that does not exist yet, in a folder that does not either', () => {
    assert.equal(isInsideRepo(join(root, 'libs', 'new', 'y.ts'), root), true);
  });

  it('refuses a file next to the repo', () => {
    assert.equal(isInsideRepo(join(outside, 'secret.txt'), root), false);
  });

  it('refuses a file reached through a link that points out of the repo', () => {
    assert.equal(isInsideRepo(join(root, 'libs', 'escape', 'secret.txt'), root), false);
    assert.equal(isInsideRepo(join(root, 'libs', 'escape', 'new.txt'), root), false);
  });

  it('refuses a hard link, whose content is shared with a file outside', () => {
    assert.equal(isInsideRepo(join(root, 'libs', 'hard.ts'), root), false);
  });

  it('refuses a folder', () => {
    assert.equal(isInsideRepo(join(root, 'libs', 'a'), root), false);
  });

  it('refuses .git and node_modules', () => {
    assert.equal(isInsideRepo(join(root, '.git', 'config'), root), false);
    assert.equal(isInsideRepo(join(root, 'node_modules', 'pkg', 'index.js'), root), false);
  });

  it('refuses nothing and non-strings', () => {
    assert.equal(isInsideRepo('', root), false);
    assert.equal(isInsideRepo(undefined, root), false);
  });
});

describe('the format-and-lint hook itself', () => {
  const hook = join(repoRoot(), 'tools', 'claude', 'format-and-lint.mjs');
  const run = file => spawnSync(process.execPath, [hook], { input: JSON.stringify({ tool_input: { file_path: file } }), encoding: 'utf8' });
  let outsideDir;
  let insideDir;

  before(() => {
    outsideDir = mkdtempSync(join(tmpdir(), 'hook-outside-'));
    insideDir = mkdtempSync(join(repoRoot(), 'tools', 'claude', '.test-'));
  });

  after(() => {
    rmSync(outsideDir, { recursive: true, force: true });
    rmSync(insideDir, { recursive: true, force: true });
  });

  it('leaves a file outside the repo byte for byte as it was', () => {
    const file = join(outsideDir, 'outside.ts');
    writeFileSync(file, MESSY);
    const before = hash(file);
    const result = run(file);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(hash(file), before);
  });

  it('still fixes and formats a file inside the repo', () => {
    const file = join(insideDir, 'inside.ts');
    writeFileSync(file, MESSY);
    const result = run(file);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(readFileSync(file, 'utf8'), 'export function f(a: number) {\n  const b = a;\n  return b + 1;\n}\n');
  });
});
