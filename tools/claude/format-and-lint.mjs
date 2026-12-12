/**
 * Claude Code hook (PostToolUse, Edit|Write): tidies the file Claude just changed.
 *
 * 1. ESLint fixes what it can (TS/JS only). What is left goes back to Claude
 *    (exit code 2, message on stderr), so it is corrected in the same step
 *    instead of turning up later in `nx lint` or in CI.
 * 2. Prettier formats the file (every type it knows), so a diff never mixes
 *    real changes with formatting.
 *
 * Uses the ESLint and Prettier APIs with the workspace's own config files, so
 * the result is the same as `nx lint` and `prettier --check` in CI.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { extname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ESLint } from 'eslint';
import * as prettier from 'prettier';

const LINTED = new Set(['.ts', '.mts', '.cts', '.js', '.mjs', '.cjs']);

const input = JSON.parse(readFileSync(0, 'utf8'));
const file = input.tool_input?.file_path;
// The workspace root, two folders up from here. Not CLAUDE_PROJECT_DIR: in
// Git Bash on Windows that can come as /d/..., which Node reads as D:\d\...
const root = resolve(fileURLToPath(import.meta.url), '../../..');

if (!file || relative(root, file).startsWith('..')) process.exit(0);

let lintErrors = '';
if (LINTED.has(extname(file))) {
  const eslint = new ESLint({ cwd: root, fix: true });
  if (!(await eslint.isPathIgnored(file))) {
    const results = await eslint.lintFiles([file]);
    await ESLint.outputFixes(results);
    const errors = results.reduce((sum, result) => sum + result.errorCount, 0);
    if (errors) {
      const formatter = await eslint.loadFormatter('stylish');
      lintErrors = `ESLint found ${errors} error(s) in ${relative(root, file)}:\n${await formatter.format(results)}`;
    }
  }
}

// After ESLint, so its fixes are formatted too
const info = await prettier.getFileInfo(file, { ignorePath: [resolve(root, '.gitignore'), resolve(root, '.prettierignore')], resolveConfig: true });
if (!info.ignored && info.inferredParser) {
  const source = readFileSync(file, 'utf8');
  const options = await prettier.resolveConfig(file);
  const formatted = await prettier.format(source, { ...options, filepath: file });
  if (formatted !== source) writeFileSync(file, formatted);
}

if (lintErrors) {
  console.error(lintErrors);
  process.exit(2);
}
