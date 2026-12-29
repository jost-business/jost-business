import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { execFile } from 'node:child_process';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import Fastify, { type FastifyInstance } from 'fastify';
import postgres, { type Sql } from 'postgres';
import type { MealEstimator } from '../app/meals/estimator';

const run = promisify(execFile);

export interface TestApp {
  app: FastifyInstance;
  /** LEARN_DIR of this app. */
  learnDir: string;
  /** Logs a new user in, an admin and a learner of the sets if asked, and gives the cookie header to send along. */
  /** `srs`: the sets it learns with Learn SRS (ADR 0017); all of its sets unless given. */
  login(options?: {
    admin?: boolean;
    sets?: readonly string[];
    srs?: readonly string[];
    speaks?: readonly string[];
    meals?: boolean;
  }): Promise<{ userId: string; cookie: string }>;
  /** A user who can log in with this e-mail address and password. */
  createUser(email: string, password: string, name?: string): Promise<string>;
  /** Drops the database and the audio folder. */
  close(): Promise<void>;
}

/** Data written before the newest migrations run, to test what they do with it. */
export interface Seed {
  /** The last migration to apply before seeding, e.g. '013_user_roles.sql'. */
  upTo: string;
  run(sql: Sql): Promise<unknown>;
}

/**
 * The API against a database of its own, created for one test file from
 * DATABASE_URL and dropped afterwards, with all migrations applied. The
 * plugins are registered by hand: autoload cannot import TypeScript in tests.
 * LEARN_DIR is a fresh temporary folder. Meals are estimated by the given
 * (fake) estimators, by none unless a test brings some.
 */
export async function createTestApp(seed?: Seed, estimators: readonly MealEstimator[] = []): Promise<TestApp> {
  const baseUrl = process.env['DATABASE_URL'];
  if (!baseUrl) throw new Error('DATABASE_URL is not set: the API tests need Postgres');

  const name = `api_test_${randomBytes(6).toString('hex')}`;
  const admin = postgres(baseUrl, { max: 1, onnotice: () => undefined });
  await admin.unsafe(`CREATE DATABASE ${name}`);
  const url = new URL(baseUrl);
  url.pathname = `/${name}`;

  const learnDir = await mkdtemp(join(tmpdir(), 'learn-test-'));
  process.env['DATABASE_URL'] = url.toString();
  process.env['LEARN_DIR'] = learnDir;
  process.env['PHOTOS_DIR'] = join(learnDir, 'photos');
  process.env['MEALS_DIR'] = join(learnDir, 'meals');
  const migrationsDir = join(import.meta.dirname, '../migrations');
  process.env['MIGRATIONS_DIR'] = migrationsDir;

  const dropAll = async () => {
    await admin.unsafe(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
    await admin.end();
    await rm(learnDir, { recursive: true, force: true });
  };

  // Imported only now: the audio module reads LEARN_DIR when it is loaded
  const app = Fastify();
  try {
    if (seed) await seedOldSchema(url.toString(), migrationsDir, seed);
    (await import('../app/plugins/authz')).trackRoutes(app);
    app.register((await import('../app/plugins/sensible')).default);
    app.register((await import('../app/plugins/db')).default);
    app.register((await import('../app/plugins/migrations')).default);
    app.register((await import('../app/plugins/auth')).default);
    app.register((await import('../app/plugins/authz')).default);
    app.register((await import('../app/plugins/rate-limit')).default);
    app.register((await import('../app/plugins/access-events')).default);
    app.register((await import('../app/plugins/photos')).default);
    app.register((await import('../app/plugins/learn')).default);
    app.register((await import('../app/plugins/meals')).default, { estimators });
    app.register((await import('../app/routes/root')).default);
    app.register((await import('../app/routes/auth')).default);
    app.register((await import('../app/routes/access')).default);
    app.register((await import('../app/routes/trips')).default);
    app.register((await import('../app/routes/photos')).default);
    app.register((await import('../app/routes/learn')).default);
    app.register((await import('../app/routes/learn-wishes')).default);
    app.register((await import('../app/routes/meals')).default);
    app.register((await import('../app/routes/admin')).default);
    app.register((await import('../app/routes/login')).default);
    await app.ready();
  } catch (error) {
    await app.close().catch(() => undefined);
    await dropAll();
    throw error;
  } finally {
    process.env['DATABASE_URL'] = baseUrl;
  }

  return {
    app,
    learnDir,
    async login({ admin = false, sets = [], srs = sets, speaks = [], meals = false } = {}) {
      const userId = randomUUID();
      const token = randomBytes(32).toString('base64url');
      await app.sql`INSERT INTO users (id, email, name, password_hash) VALUES (${userId}, ${`${userId}@test`}, 'Test', 'x')`;
      if (admin) await app.sql`INSERT INTO user_roles (user_id, role) VALUES (${userId}, 'admin')`;
      for (const language of sets) {
        await app.sql`INSERT INTO learn_set_members (user_id, language, srs) VALUES (${userId}, ${language}, ${srs.includes(language)})`;
      }
      for (const language of speaks) await app.sql`INSERT INTO learn_set_speakers (user_id, language) VALUES (${userId}, ${language})`;
      if (meals) await app.sql`INSERT INTO meal_users (user_id) VALUES (${userId})`;
      await app.sql`
        INSERT INTO sessions (id, user_id, expires_at)
        VALUES (${createHash('sha256').update(token).digest('hex')}, ${userId}, now() + interval '1 day')
      `;
      return { userId, cookie: `__Host-session=${token}` };
    },
    async createUser(email, password, name = 'Test') {
      const userId = randomUUID();
      const { hashPassword } = await import('../app/auth/password');
      await app.sql`INSERT INTO users (id, email, name, password_hash) VALUES (${userId}, ${email}, ${name}, ${await hashPassword(password)})`;
      return userId;
    },
    async close() {
      await app.close();
      await dropAll();
    },
  };
}

/**
 * Applies the migrations up to seed.upTo and records them as the migrations
 * plugin does, so the app applies only the later ones, then writes the seed.
 */
async function seedOldSchema(url: string, migrationsDir: string, seed: Seed): Promise<void> {
  const sql = postgres(url, { max: 1, onnotice: () => undefined });
  try {
    await sql`CREATE TABLE schema_migrations (name TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())`;
    const files = (await readdir(migrationsDir)).filter(file => file.endsWith('.sql') && file <= seed.upTo).sort();
    if (!files.includes(seed.upTo)) throw new Error(`No migration ${seed.upTo}`);
    for (const file of files) {
      await sql.begin(async tx => {
        await tx.unsafe(await readFile(join(migrationsDir, file), 'utf8'));
        await tx`INSERT INTO schema_migrations (name) VALUES (${file})`;
      });
    }
    await seed.run(sql);
  } finally {
    await sql.end();
  }
}

/** A tone of the given length as an MP4 with AAC audio, like a screen recording. */
export async function makeRecording(seconds: number, dir: string): Promise<string> {
  const file = join(dir, `tone-${randomBytes(4).toString('hex')}.mp4`);
  await run('ffmpeg', [
    '-hide_banner',
    '-loglevel',
    'error',
    '-f',
    'lavfi',
    '-i',
    `sine=frequency=440:sample_rate=8000:duration=${seconds}`,
    '-c:a',
    'aac',
    '-b:a',
    '16k',
    '-y',
    file,
  ]);
  return file;
}

/** A multipart body with text fields first and then one file, as browsers send FormData. */
export function multipart(fields: Record<string, string>, file: { name: string; data: Buffer; type: string }) {
  const boundary = `----test${randomBytes(8).toString('hex')}`;
  const parts: Buffer[] = [];
  for (const [key, value] of Object.entries(fields)) {
    parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${key}"\r\n\r\n${value}\r\n`));
  }
  parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${file.name}"\r\nContent-Type: ${file.type}\r\n\r\n`));
  parts.push(file.data, Buffer.from(`\r\n--${boundary}--\r\n`));
  return { payload: Buffer.concat(parts), headers: { 'content-type': `multipart/form-data; boundary=${boundary}` } };
}
