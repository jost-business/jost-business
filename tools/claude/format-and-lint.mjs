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
 *
 * Files outside the repo are none of its business (see repo-path.mjs). The
 * hook reads the file once and writes it once, itself, through the checked
 * real path; the tools only get its text.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { extname, relative, resolve } from 'node:path';
import { ESLint } from 'eslint';
import * as prettier from 'prettier';
import { repoFile, repoRoot } from './repo-path.mjs';

const LINTED = new Set(['.ts', '.mts', '.cts', '.js', '.mjs', '.cjs']);

const input = JSON.parse(readFileSync(0, 'utf8'));
const root = repoRoot();
const file = repoFile(input.tool_input?.file_path, root);
if (!file) process.exit(0);

const original = readFileSync(file, 'utf8');
let text = original;

let lintErrors = '';
if (LINTED.has(extname(file))) {
  const eslint = new ESLint({ cwd: root, fix: true });
  if (!(await eslint.isPathIgnored(file))) {
    const [result] = await eslint.lintText(text, { filePath: file });
    if (result.output !== undefined) text = result.output;
    if (result.errorCount) {
      const formatter = await eslint.loadFormatter('stylish');
      lintErrors = `ESLint found ${result.errorCount} error(s) in ${relative(root, file)}:\n${await formatter.format([result])}`;
    }
  }
}

// After ESLint, so its fixes are formatted too
const info = await prettier.getFileInfo(file, { ignorePath: [resolve(root, '.gitignore'), resolve(root, '.prettierignore')], resolveConfig: true });
if (!info.ignored && info.inferredParser) {
  const options = await prettier.resolveConfig(file);
  text = await prettier.format(text, { ...options, filepath: file });
}

// Checked again right before writing: the folders could have changed while
// ESLint and Prettier ran. (A small window stays; only a container closes it.)
if (text !== original && repoFile(file, root) === file) writeFileSync(file, text);

if (lintErrors) {
  console.error(lintErrors);
  process.exit(2);
}
