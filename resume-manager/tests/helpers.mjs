// A real SQLite database built from the repository's migrations, behind a
// minimal stand-in for the D1 binding.
import { readFileSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { handleJobFeed } from '../src/job-feed.js';

const migrations = new URL('../migrations/', import.meta.url);

export function createEnv() {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON');
  for (const file of readdirSync(migrations).filter((f) => f.endsWith('.sql')).sort()) {
    db.exec(readFileSync(new URL(file, migrations), 'utf8'));
  }
  const statement = (sql, args = []) => ({
    bind: (...next) => statement(sql, next),
    first: async () => db.prepare(sql).get(...args) ?? null,
    all: async () => ({ results: db.prepare(sql).all(...args) }),
    run: async () => db.prepare(sql).run(...args),
    runNow: () => db.prepare(sql).run(...args)
  });
  // Like D1, a batch is one transaction.
  const batch = async (statements) => {
    db.exec('BEGIN');
    try { const out = statements.map((s) => s.runNow()); db.exec('COMMIT'); return out; }
    catch (error) { db.exec('ROLLBACK'); throw error; }
  };
  const now = new Date().toISOString();
  for (const [id, owner] of [['owner', 1], ['other', 0]]) {
    db.prepare("INSERT OR REPLACE INTO users (id,email,password_hash,is_owner,created_at,updated_at) VALUES (?,?,'x',0,?,?)").run(id, `${id}@example.com`, now, now);
    if (owner) { db.exec('UPDATE users SET is_owner = 0'); db.prepare('UPDATE users SET is_owner = 1 WHERE id = ?').run(id); }
  }
  return { db, env: { DB: { prepare: (sql) => statement(sql), batch } } };
}

export async function call(env, userId, method, path, body) {
  const request = new Request(`http://localhost${path}`, { method, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body) });
  const response = await handleJobFeed(request, env, userId, new Headers({ 'Content-Type': 'application/json' }));
  return { status: response.status, ...(await response.json()) };
}

