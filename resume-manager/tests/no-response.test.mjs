import test from 'node:test';
import assert from 'node:assert/strict';
import { createEnv } from './helpers.mjs';
import { closeUnansweredApplications } from '../src/no-response.js';

const NOW = new Date('2027-01-01T08:00:00Z');
const OLD = '2026-11-02'; // exactly 60 days before NOW
const RECENT = '2026-11-03'; // 59 days

function seed(db, id, { user = 'owner', status = 'APPLIED', applied = OLD, updated = OLD } = {}) {
  db.prepare('INSERT OR IGNORE INTO companies (id,user_id,name,created_at) VALUES (?,?,?,?)').run(`co-${user}`, user, 'Acme', OLD);
  db.prepare('INSERT INTO opportunities (id,user_id,company_id,job_title,status,date_applied,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?)')
    .run(id, user, `co-${user}`, 'Role', status, applied, `${updated}T10:00:00.000Z`, `${updated}T10:00:00.000Z`);
}

const statusOf = (db, id) => db.prepare('SELECT status FROM opportunities WHERE id = ?').get(id).status;

test('only unanswered applications older than 60 days close', async () => {
  const { db, env } = createEnv();
  seed(db, 'old');
  seed(db, 'no-date', { applied: null });
  seed(db, 'recent', { applied: RECENT, updated: RECENT });
  seed(db, 'touched', { updated: RECENT });
  seed(db, 'review', { status: 'UNDER_REVIEW' });
  seed(db, 'considering', { status: 'CONSIDERING' });
  seed(db, 'interview');
  db.prepare("INSERT INTO interviews (id,opportunity_id,round_number,round_title,interview_date,created_at) VALUES ('i','interview',1,'HR',?,?)").run(OLD, OLD);
  seed(db, 'theirs', { user: 'other' });

  await closeUnansweredApplications(env, 'owner', NOW);

  assert.equal(statusOf(db, 'old'), 'NO_RESPONSE');
  assert.equal(statusOf(db, 'no-date'), 'NO_RESPONSE');
  for (const id of ['recent', 'touched', 'interview', 'theirs']) assert.equal(statusOf(db, id), 'APPLIED', id);
  assert.equal(statusOf(db, 'review'), 'UNDER_REVIEW');
  assert.equal(statusOf(db, 'considering'), 'CONSIDERING');
});
