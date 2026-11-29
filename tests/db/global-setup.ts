import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Client } from 'pg';
import { randomUUID } from 'node:crypto';

/**
 * Creates a fresh database, applies the Supabase shim and every migration in order. Tests
 * then exercise RLS and workflow functions exactly as PostgREST would: by switching to the
 * `authenticated` role and setting request.jwt.claims for the simulated user.
 */
export const TEST_DATABASE = `offertrust_test_${randomUUID().replaceAll('-', '')}`;

export function adminUrl(database = 'postgres'): string {
  const base = process.env.TEST_DATABASE_URL ?? 'postgres://postgres:postgres@127.0.0.1:54322/postgres';
  const url = new URL(base);
  url.pathname = `/${database}`;
  return url.toString();
}

export default async function setup(): Promise<() => Promise<void>> {
  if (!['localhost', '127.0.0.1', '[::1]'].includes(new URL(adminUrl()).hostname) && process.env.ALLOW_REMOTE_DB_TESTS !== 'true') {
    throw new Error('Database tests require a local PostgreSQL server. Set ALLOW_REMOTE_DB_TESTS=true only for a dedicated remote test server.');
  }
  const admin = new Client({ connectionString: adminUrl() });
  await admin.connect();
  await admin.query(`create database ${TEST_DATABASE}`);
  await admin.end();

  const db = new Client({ connectionString: adminUrl(TEST_DATABASE) });
  await db.connect();
  try {
    await db.query(readFileSync(resolve(__dirname, 'supabase-shim.sql'), 'utf8'));
    const dir = resolve(__dirname, '../../supabase/migrations');
    for (const file of readdirSync(dir).filter((name) => name.endsWith('.sql')).sort()) {
      await db.query(readFileSync(join(dir, file), 'utf8'));
    }
  } finally {
    await db.end();
  }
  process.env.OFFERTRUST_TEST_DB_URL = adminUrl(TEST_DATABASE);
  return async () => {
    const cleanup = new Client({ connectionString: adminUrl() });
    await cleanup.connect();
    try { await cleanup.query(`drop database ${TEST_DATABASE} with (force)`); }
    finally { await cleanup.end(); }
  };
}
