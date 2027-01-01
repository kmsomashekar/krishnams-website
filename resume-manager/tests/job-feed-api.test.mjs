// Job Feed API against a real SQLite database built from the repository's
// migrations, through a minimal stand-in for the D1 binding.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { handleJobFeed, canonicalUrl } from '../src/job-feed.js';
import { jobs } from './fixtures/job-samples.mjs';

const migrations = new URL('../migrations/', import.meta.url);

function createEnv() {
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

async function call(env, userId, method, path, body) {
  const request = new Request(`http://localhost${path}`, { method, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body) });
  const response = await handleJobFeed(request, env, userId, new Headers({ 'Content-Type': 'application/json' }));
  return { status: response.status, ...(await response.json()) };
}

const newJob = (extra = {}) => ({ ...jobs.ciso, company_name: 'Acme Pvt Ltd', source_url: 'https://jobs.example.com/1', ...extra });
const count = (db, table) => db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n;

test('paths outside the Job Feed are left to the rest of the Worker', async () => {
  const { env } = createEnv();
  assert.equal(await handleJobFeed(new Request('http://localhost/api/v1/job-feeder'), env, 'owner', new Headers()), null);
});

test('every Job Feed endpoint requires a user', async () => {
  const { env } = createEnv();
  for (const [method, path] of [['GET', ''], ['POST', ''], ['GET', '/profiles'], ['PUT', '/profiles'], ['PATCH', '/x'], ['POST', '/x/add-to-opportunity']]) {
    assert.equal((await call(env, null, method, `/api/v1/job-feed${path}`)).status, 401);
  }
});

test('only the owner gets a pre-filled background', async () => {
  const { env, db } = createEnv();
  const owner = (await call(env, 'owner', 'GET', '/api/v1/job-feed/profiles')).data.profile;
  const other = (await call(env, 'other', 'GET', '/api/v1/job-feed/profiles')).data.profile;
  assert.ok(owner.candidate.certifications.includes('CISM'));
  assert.deepEqual(other.candidate.certifications, []);
  await call(env, 'owner', 'GET', '/api/v1/job-feed/profiles');
  assert.equal(count(db, 'job_search_profiles'), 2);
});

test('profile updates keep unsent fields, validate input and re-score jobs', async () => {
  const { env } = createEnv();
  await call(env, 'owner', 'POST', '/api/v1/job-feed', newJob());
  const before = (await call(env, 'owner', 'GET', '/api/v1/job-feed')).data.jobs[0].match_score;
  const saved = await call(env, 'owner', 'PUT', '/api/v1/job-feed/profiles', { keywords: [], candidate: { skills: [], certifications: [] } });
  assert.equal(saved.status, 200);
  assert.equal(saved.data.rescored, 1);
  assert.ok(saved.data.profile.titles.includes('CISO'));
  assert.equal(saved.data.profile.candidate.years_experience, 25);
  assert.ok((await call(env, 'owner', 'GET', '/api/v1/job-feed')).data.jobs[0].match_score < before);
  for (const bad of [{ titles: 'CISO' }, { min_match_score: 101 }, { max_applicants: -1 }, { candidate: [] }, 'null', 'not json']) {
    assert.equal((await call(env, 'owner', 'PUT', '/api/v1/job-feed/profiles', bad)).status, 400, JSON.stringify(bad));
  }
});

test('import scores the job and rejects invalid input', async () => {
  const { env } = createEnv();
  const ok = await call(env, 'owner', 'POST', '/api/v1/job-feed', newJob());
  assert.equal(ok.status, 201);
  assert.ok(ok.data.match_score >= 80);
  for (const bad of [{ title: '' }, { description: '' }, { source_url: 'javascript:alert(1)' }, { source_url: 'example.com' }, { applicant_count: 'many' }, { posted_date: 'yesterday' }, { title: 5 }]) {
    assert.equal((await call(env, 'owner', 'POST', '/api/v1/job-feed', newJob(bad))).status, 400, JSON.stringify(bad));
  }
});

test('duplicates are rejected however they are re-entered', async () => {
  const { env, db } = createEnv();
  await call(env, 'owner', 'POST', '/api/v1/job-feed', newJob());
  for (const variant of [
    {},
    { source_url: 'https://www.jobs.example.com/1/?utm_source=mail' },
    { source_url: '' },
    { company_name: 'ACME Private Limited' }
  ]) {
    const result = await call(env, 'owner', 'POST', '/api/v1/job-feed', newJob(variant));
    assert.equal(result.status, 409, JSON.stringify(variant));
    assert.equal(result.error.code, 'DUPLICATE_JOB');
  }
  // A different location with a different link is a separate opening.
  assert.equal((await call(env, 'owner', 'POST', '/api/v1/job-feed', newJob({ location: 'Chennai', source_url: 'https://jobs.example.com/2' }))).status, 201);
  // Another user can import the same job.
  await call(env, 'other', 'GET', '/api/v1/job-feed/profiles');
  assert.equal((await call(env, 'other', 'POST', '/api/v1/job-feed', newJob())).status, 201);
  assert.equal(count(db, 'job_feed_jobs'), 3);
});

test('two identical imports at once create one job', async () => {
  const { env, db } = createEnv();
  await call(env, 'owner', 'GET', '/api/v1/job-feed/profiles');
  const results = await Promise.all([1, 2].map(() => call(env, 'owner', 'POST', '/api/v1/job-feed', newJob())));
  assert.deepEqual(results.map((r) => r.status).sort(), [201, 409]);
  assert.equal(count(db, 'job_feed_jobs'), 1);
});

test('LinkedIn links to one posting are recognised', () => {
  assert.equal(canonicalUrl('https://www.linkedin.com/jobs/view/ciso-at-acme-4012345678/?trk=x'), canonicalUrl('https://in.linkedin.com/jobs/search/?currentJobId=4012345678'));
});

test('status changes, filters and search', async () => {
  const { env } = createEnv();
  const id = (await call(env, 'owner', 'POST', '/api/v1/job-feed', newJob())).data.id;
  for (const status of ['SAVED', 'REVIEWED', 'SKIPPED']) {
    assert.equal((await call(env, 'owner', 'PATCH', `/api/v1/job-feed/${id}`, { status })).status, 200);
    assert.equal((await call(env, 'owner', 'GET', `/api/v1/job-feed?status=${status}`)).data.jobs.length, 1);
  }
  for (const status of ['ADDED_TO_OPPORTUNITIES', 'NOPE', undefined]) {
    assert.equal((await call(env, 'owner', 'PATCH', `/api/v1/job-feed/${id}`, { status })).status, 400);
  }
  const long = 'a'.repeat(90);
  assert.equal((await call(env, 'owner', 'GET', `/api/v1/job-feed?q=${long}`)).data.jobs.length, 0);
  assert.equal((await call(env, 'owner', 'GET', '/api/v1/job-feed?q=acme')).data.jobs.length, 1);
  const filtered = (await call(env, 'owner', 'GET', '/api/v1/job-feed?status=NEW')).data;
  assert.equal(filtered.jobs.length, 0);
  assert.equal(filtered.summary.total, 1);
});

test('a user cannot see or change another user\'s jobs', async () => {
  const { env, db } = createEnv();
  const id = (await call(env, 'owner', 'POST', '/api/v1/job-feed', newJob())).data.id;
  assert.equal((await call(env, 'other', 'GET', '/api/v1/job-feed')).data.jobs.length, 0);
  assert.equal((await call(env, 'other', 'PATCH', `/api/v1/job-feed/${id}`, { status: 'SKIPPED' })).status, 404);
  assert.equal((await call(env, 'other', 'POST', `/api/v1/job-feed/${id}/add-to-opportunity`)).status, 404);
  assert.equal(count(db, 'opportunities'), 0);
});

test('adding to Opportunities saves the company, opportunity and JD once', async () => {
  const { env, db } = createEnv();
  const id = (await call(env, 'owner', 'POST', '/api/v1/job-feed', newJob())).data.id;
  const path = `/api/v1/job-feed/${id}/add-to-opportunity`;
  const results = await Promise.all([call(env, 'owner', 'POST', path), call(env, 'owner', 'POST', path)]);
  assert.equal(results[0].data.opportunity_id, results[1].data.opportunity_id);
  for (const table of ['companies', 'opportunities', 'job_descriptions']) assert.equal(count(db, table), 1, table);
  const opportunity = db.prepare('SELECT * FROM opportunities').get();
  assert.equal(opportunity.status, 'CONSIDERING');
  assert.equal(opportunity.user_id, 'owner');
  assert.equal(db.prepare('SELECT raw_text FROM job_descriptions').get().raw_text, jobs.ciso.description.trim());
  assert.equal((await call(env, 'owner', 'PATCH', `/api/v1/job-feed/${id}`, { status: 'SAVED' })).status, 409);
});

test('an existing company is reused, and a deleted Opportunity can be re-added', async () => {
  const { env, db } = createEnv();
  db.prepare("INSERT INTO companies (id,user_id,name,created_at) VALUES ('c1','owner','acme',?)").run(new Date().toISOString());
  const id = (await call(env, 'owner', 'POST', '/api/v1/job-feed', newJob())).data.id;
  const path = `/api/v1/job-feed/${id}/add-to-opportunity`;
  const first = await call(env, 'owner', 'POST', path);
  assert.equal(first.data.company_reused, true);
  assert.equal(count(db, 'companies'), 1);
  db.prepare('DELETE FROM opportunities WHERE id = ?').run(first.data.opportunity_id);
  assert.equal((await call(env, 'owner', 'GET', '/api/v1/job-feed')).data.jobs[0].status, 'REVIEWED');
  assert.equal((await call(env, 'owner', 'POST', path)).status, 201);
});
