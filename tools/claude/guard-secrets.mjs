/**
 * Claude Code hook (PreToolUse, Bash and PowerShell): stops shell commands that touch secrets.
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
  // In any case: Windows opens .env for .ENV too.
  // .env and all its variants, but not .env.example and not process.env
  { pattern: /(?<![\w.])\.env(?!\.example\b)(?![\w-])/i, what: '.env' },
  // The folder as a whole too: copying it takes the keys along
  { pattern: /(?<![\w-])certs(?![\w-])|\b(?:key|privkey)\.pem\b|\*\.pem\b/i, what: 'a certificate key' },
  { pattern: /\/etc\/letsencrypt\b/i, what: "the Let's Encrypt folder" },
  // Prints the services with the passwords filled in, unless it is asked for names or a check only
  {
    pattern:
      /\bdocker(?:\.exe)?[\s-]compose(?:\s+-\S+(?:\s+(?!config\b|convert\b)[^\s-]\S*)?)*\s+(?:config|convert)\b(?![^;|&\n]*\s(?:-q|--quiet|--services|--volumes|--images|--profiles)\b)/i,
    what: 'the filled-in Compose file',
  },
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
