/**
 * Creates an account, or sets a new password if the e-mail already exists.
 * There is no sign-up page. With --admin the account becomes an admin
 * (ADR 0012); without it, an existing account keeps the role it has.
 *
 *   docker compose exec -it api node apps/api/src/cli/create-user.js you@example.com "Your Name" [--admin]
 *
 * The password is asked for interactively and never echoed, so it does not
 * end up in the shell history. The API must have started once, so the
 * migrations have created the tables.
 */
import './workspace-libs';
import postgres from 'postgres';
import { isAcceptablePassword, PASSWORD_RULE } from '@jost/models';
import { hashPassword } from '../app/auth/password';

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const admin = args.includes('--admin');
  const [email, name, ...rest] = args.filter(arg => arg !== '--admin');
  if (!email?.includes('@') || !name || rest.length > 0) {
    console.error('Usage: create-user <email> <name> [--admin]');
    process.exit(1);
  }
  const url = process.env['DATABASE_URL'];
  if (!url) throw new Error('DATABASE_URL is not set');

  const password = await askHidden('Password: ');
  if (!isAcceptablePassword(password)) throw new Error(PASSWORD_RULE);
  if ((await askHidden('Repeat password: ')) !== password) throw new Error('The passwords do not match');

  const sql = postgres(url);
  const passwordHash = await hashPassword(password);
  try {
    const user = await sql.begin(async tx => {
      const [row] = await tx<{ id: string; created: boolean }[]>`
        INSERT INTO users (email, name, password_hash)
        VALUES (${email.trim().toLowerCase()}, ${name}, ${passwordHash})
        ON CONFLICT (email) DO UPDATE SET name = EXCLUDED.name, password_hash = EXCLUDED.password_hash
        RETURNING id, (xmax = 0) AS created
      `;
      if (admin) await tx`INSERT INTO user_roles (user_id, role) VALUES (${row.id}, 'admin') ON CONFLICT DO NOTHING`;
      // A new password logs out every existing session of that account
      if (!row.created) await tx`DELETE FROM sessions WHERE user_id = ${row.id}`;
      return row;
    });
    const role = admin ? ' as an admin' : '';
    console.log(user.created ? `Created ${email}${role}` : `Updated ${email}${role} and ended its sessions`);
  } finally {
    await sql.end();
  }
}

/** Reads a line from the terminal without showing what is typed. */
function askHidden(prompt: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const { stdin, stdout } = process;
    if (!stdin.isTTY) return reject(new Error('Run this in an interactive terminal (docker compose exec -it ...)'));
    stdout.write(prompt);
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding('utf8');
    let input = '';
    const onData = (char: string) => {
      if (char === '\r' || char === '\n') {
        stdin.setRawMode(false);
        stdin.pause();
        stdin.off('data', onData);
        stdout.write('\n');
        resolve(input);
      } else if (char === '\u0003') {
        process.exit(130); // Ctrl+C
      } else if (char === '\u007f' || char === '\b') {
        input = input.slice(0, -1);
      } else {
        input += char;
      }
    };
    stdin.on('data', onData);
  });
}

main().catch(error => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
