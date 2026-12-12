/**
 * Claude Code hook (PreToolUse, Bash): stops shell commands that touch secrets.
 *
 * The deny rules in .claude/settings.json already keep Read, Edit and Write
 * away from .env and the certificates, but they do not look inside shell
 * commands: `cat .env` would get through. This hook does.
 *
 * Exit code 2 blocks the call; what goes to stderr is shown to Claude as the
 * reason, so it can do the task another way.
 */
import { readFileSync } from 'node:fs';

const SECRETS = [
  // .env and .env.local, but not .env.example and not process.env
  { pattern: /(?<![\w.])\.env(?:\.local)?(?![\w.-])/, what: '.env' },
  { pattern: /\bcerts\/\S*\.pem\b|\b(?:key|privkey)\.pem\b/, what: 'a certificate key' },
  { pattern: /\/etc\/letsencrypt\b/, what: "the Let's Encrypt folder" },
];

const input = JSON.parse(readFileSync(0, 'utf8'));
const command = input.tool_input?.command ?? '';

const hit = SECRETS.find(secret => secret.pattern.test(command));
if (hit) {
  console.error(
    `Blocked: this command touches ${hit.what}, which holds secrets. ` + 'Use .env.example for the variable names; ask the user if a value is needed.',
  );
  process.exit(2);
}
