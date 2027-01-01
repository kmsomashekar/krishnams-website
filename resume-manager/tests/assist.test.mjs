import test from 'node:test';
import assert from 'node:assert/strict';
import { createEnv, call } from './helpers.mjs';
import { handleAssist, roleType } from '../src/assist.js';
import { buildDigest, sendDigest, handleDigestTest } from '../src/digest.js';
import { captureSharedPost } from '../frontend/src/lib/share.js';

const NOW = new Date('2027-01-01T01:30:00Z');
const answer = (value) => async () => ({ success: true, text: typeof value === 'string' ? value : JSON.stringify(value) });
const never = async () => { throw new Error('the AI must not be called'); };

async function assist(env, userId, method, path, body, ai = never) {
  const request = new Request(`http://localhost/api/v1/assist${path}`, { method, body: body && JSON.stringify(body) });
  const response = await handleAssist(request, env, userId, new Headers(), ai);
  return { status: response.status, ...(await response.json()) };
}

function seed(db) {
  db.prepare("INSERT INTO companies (id,user_id,name,created_at) VALUES ('co','owner','Acme Pvt Ltd','x')").run();
  db.prepare("INSERT INTO contacts (id,user_id,person_name,company,created_at,updated_at) VALUES ('c','owner','Priya','Acme','x','x')").run();
  db.prepare("INSERT INTO contacts (id,user_id,person_name,company,created_at,updated_at) VALUES ('t','other','Theirs','Acme','x','x')").run();
  db.prepare("INSERT INTO resumes (id,user_id,name,is_master,created_at,updated_at) VALUES ('r','owner','Master',1,'x','x')").run();
  db.prepare("INSERT INTO resume_versions (id,resume_id,version_label,ai_context,created_at) VALUES ('v','r','v1','Led IT operations for 12 years.','x')").run();
  const opp = (id, status) => db.prepare("INSERT INTO opportunities (id,user_id,company_id,job_title,status,created_at,updated_at) VALUES (?,'owner','co',?,?,'2026-12-31','2026-12-31')").run(id, id === 'o' ? 'CISO' : 'Head of IT', status);
  opp('o', 'CONSIDERING');
  return opp;
}

test('a pasted post is read without inventing an email address', async () => {
  const { env } = createEnv();
  const found = { title: 'CISO', company_name: 'Acme', contact_email: 'made@up.com', contact_name: 'Priya', location: 5 };
  const result = await assist(env, 'owner', 'POST', '/parse-post', { text: 'We are hiring a CISO at Acme' }, answer(found));
  assert.equal(result.data.title, 'CISO');
  assert.equal(result.data.contact_email, '');
  assert.equal(result.data.location, '');
  assert.equal((await assist(env, 'owner', 'POST', '/parse-post', { text: '' })).status, 400);
  assert.equal((await assist(env, null, 'POST', '/parse-post', { text: 'x' })).status, 401);
  assert.equal((await assist(env, 'owner', 'POST', '/parse-post', { text: 'x' }, answer('not json'))).status, 502);
  assert.equal((await assist(env, 'owner', 'POST', '/parse-post', { text: 'x' }, async () => ({ errorType: 'PROVIDER_ERROR', status: 429 }))).status, 429);
});

test('contacts are matched by company and only for their owner', async () => {
  const { db, env } = createEnv();
  seed(db);
  assert.deepEqual((await assist(env, 'owner', 'GET', '/contacts?company=ACME%20Limited')).data.contacts.map((c) => c.id), ['c']);
  assert.equal((await assist(env, 'owner', 'POST', '/referral-message', { contact_id: 't', job_title: 'CISO', company_name: 'Acme' })).status, 404);
  assert.equal((await assist(env, 'owner', 'POST', '/referral-message', { contact_id: 'c', job_title: 'CISO', company_name: 'Acme' }, answer('Hello Priya'))).data.message, 'Hello Priya');
  await call(env, 'owner', 'POST', '/api/v1/job-feed', { title: 'CISO', company_name: 'Acme', description: 'Security leadership' });
  assert.deepEqual((await call(env, 'owner', 'GET', '/api/v1/job-feed')).data.jobs[0].contacts, [{ id: 'c', person_name: 'Priya' }]);
});

test('the apply pack uses the Master Resume and flags numbers it does not contain', async () => {
  const { db, env } = createEnv();
  seed(db);
  const pack = { summary: 'Leader with 12 years.', cover_letter: 'I cut costs by 40%.', recruiter_note: 'Hello', gaps: ['CISSP', 3] };
  const ask = () => assist(env, 'owner', 'POST', '/apply-pack', { opportunity_id: 'o' }, answer(pack));
  assert.equal((await ask()).status, 400); // no job description yet
  db.prepare("INSERT INTO job_descriptions (id,opportunity_id,raw_text,created_at) VALUES ('j','o','Need a CISO with 40% savings','x')").run();
  const result = await ask();
  assert.equal(result.data.resume_label, 'Master (v1)');
  assert.deepEqual(result.data.gaps, ['CISSP']);
  assert.ok(result.data.unverified_numbers.join().includes('40'));
  assert.ok(!result.data.unverified_numbers.join().includes('12'));
  assert.equal((await assist(env, 'other', 'POST', '/apply-pack', { opportunity_id: 'o' })).status, 404);
});

test('what is working counts replies and interviews by group', async () => {
  const { db, env } = createEnv();
  const opp = seed(db);
  opp('a', 'APPLIED'); opp('b', 'REJECTED'); opp('c2', 'OFFER');
  const { total, groups } = (await assist(env, 'owner', 'GET', '/insights')).data;
  assert.deepEqual(total, { applications: 3, replies: 2, interviews: 1, offers: 1 });
  assert.equal(groups[3].rows[0].name, 'No outreach logged');
  assert.equal(roleType('Head of IT'), 'IT leadership');
  assert.equal(roleType('Director - IT & Security'), 'Security');
});

test('the daily email is sent only when there is news, and to the owner', async () => {
  const { db, env } = createEnv();
  const opp = seed(db);
  const sent = [];
  Object.assign(env, { DIGEST_FROM: 'digest@example.com', DIGEST_EMAIL: { send: async (mail) => sent.push(mail) } });
  assert.equal((await sendDigest(env, { now: NOW })).reason, 'Nothing to report.');
  assert.equal(await buildDigest(env, 'owner', NOW), null);

  opp('i', 'INTERVIEWING');
  db.prepare("INSERT INTO interviews (id,opportunity_id,round_number,round_title,interview_date,created_at) VALUES ('iv','i',1,'Panel','2027-01-02T05:30:00.000Z','x')").run();
  assert.equal((await sendDigest(env, { now: NOW })).sent, true);
  assert.equal(sent[0].to, 'owner@example.com');
  assert.match(sent[0].text, /11:00: Acme Pvt Ltd, Head of IT \(Panel\)/);

  const test = (userId) => handleDigestTest(new Request('http://localhost/api/v1/digest/test', { method: 'POST' }), env, userId, new Headers());
  assert.equal((await test('other')).status, 403);
  assert.equal((await test('owner')).status, 200);
  delete env.DIGEST_EMAIL;
  assert.equal((await test('owner')).status, 409);
});

test('shared text is kept once, without repeats', () => {
  const stored = {};
  const storage = { setItem: (k, v) => { stored[k] = v; } };
  captureSharedPost({ pathname: '/share', search: '?title=Hiring&text=Hiring+a+CISO+https%3A%2F%2Fx.in&url=https%3A%2F%2Fx.in' }, storage);
  assert.equal(stored['shared-post'], 'Hiring a CISO https://x.in');
});
