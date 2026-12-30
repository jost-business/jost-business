/**
 * The hook that keeps shell commands away from secrets: what it stops, what
 * it lets through, and that the rules hold for every shell Claude can use.
 *
 *   node --test tools/claude/
 */
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { repoRoot } from './repo-path.mjs';

const hook = join(repoRoot(), 'tools', 'claude', 'guard-secrets.mjs');
const run = command => spawnSync(process.execPath, [hook], { input: JSON.stringify({ tool_input: { command } }), encoding: 'utf8' });

describe('the guard-secrets hook', () => {
  for (const command of [
    'cat .env',
    'Get-Content .\\.env',
    'Get-Content .ENV',
    'Get-Content "C:\\repo\\.env.local"',
    'cat .env.production.local',
    'type certs\\server.pem',
    'cat certs/server.pem',
    'Get-Content Certs\\*',
    'Copy-Item certs elsewhere -Recurse',
    'cd certs; Get-Content *.pem',
    'Copy-Item Key.PEM elsewhere',
    'ls /etc/letsencrypt/live',
    'docker compose config',
    'docker-compose config',
    'docker compose -f docker-compose.yml --profile local-model config',
    'docker compose config | grep PASSWORD',
    'docker compose convert',
  ]) {
    it(`stops ${command}`, () => {
      const result = run(command);
      assert.equal(result.status, 2);
      assert.match(result.stderr, /^Blocked:/);
    });
  }

  for (const command of [
    'cat .env.example',
    "$env:NX_DAEMON='false'; npx nx test api",
    'node -p process.env.PATH',
    'git status',
    'docker compose config --quiet',
    'docker compose config --services',
    'docker compose up -d --build',
    'docker compose logs api',
  ]) {
    it(`lets ${command} through`, () => assert.equal(run(command).status, 0));
  }
});

describe('the shared settings, for Bash and PowerShell alike', () => {
  const { hooks, permissions } = JSON.parse(readFileSync(join(repoRoot(), '.claude', 'settings.json'), 'utf8'));

  for (const tool of ['Bash', 'PowerShell']) {
    it(`ask the hook before a ${tool} command`, () => {
      const { matcher } = hooks.PreToolUse.find(entry => JSON.stringify(entry.hooks).includes('guard-secrets.mjs'));
      assert.match(tool, new RegExp(`^(?:${matcher})$`));
    });

    it(`deny a forced push in ${tool}`, () => {
      for (const flag of ['--force', '-f']) assert.ok(permissions.deny.includes(`${tool}(git push ${flag}*)`));
    });
  }
});
