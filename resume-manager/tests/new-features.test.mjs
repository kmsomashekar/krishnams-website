import test from 'node:test';
import assert from 'node:assert/strict';
import { createEnv } from './helpers.mjs';
import { updateOpportunityStatus } from '../src/application-date.js';
import { dueFollowUps } from '../src/follow-ups.js';
import { daysUntilNoResponse, closeUnansweredApplications } from '../src/no-response.js';
import { closingSoon } from '../frontend/src/lib/dashboard.js';
import { interviewCalendar, opportunitiesCsv } from '../frontend/src/lib/exports.js';

const NOW = new Date('2027-01-01T08:00:00Z');

function opportunity(db, id, status, applied = null, user = 'owner') {
  db.prepare('INSERT OR IGNORE INTO companies (id,user_id,name,created_at) VALUES (?,?,?,?)').run(`co-${user}`, user, 'Acme', '2026-12-01');
  db.prepare('INSERT INTO opportunities (id,user_id,company_id,job_title,status,date_applied,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?)')
    .run(id, user, `co-${user}`, 'Role', status, applied, '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z');
}

test('Date applied is filled only when a Considering role is marked Applied', async () => {
  const { db, env } = createEnv();
  opportunity(db, 'fresh', 'CONSIDERING');
  opportunity(db, 'dated', 'CONSIDERING', '2026-12-20');
  opportunity(db, 'reopened', 'NO_RESPONSE');
  opportunity(db, 'review', 'CONSIDERING');
  opportunity(db, 'theirs', 'CONSIDERING', null, 'other');
  const change = (id, status = 'APPLIED') => updateOpportunityStatus(env, 'owner', id, status, NOW);

  assert.equal((await change('fresh')).date_applied, '2027-01-01');
  assert.equal((await change('dated')).date_applied, '2026-12-20');
  assert.equal((await change('reopened')).date_applied, null);
  assert.equal((await change('review', 'UNDER_REVIEW')).date_applied, null);
  assert.equal(await change('theirs'), null);
  assert.equal(db.prepare("SELECT status FROM opportunities WHERE id='theirs'").get().status, 'CONSIDERING');
});

test('follow-ups are listed once per contact until done or rescheduled', async () => {
  const { db, env } = createEnv();
  const contact = (id, user = 'owner') => db.prepare("INSERT INTO contacts (id,user_id,person_name,created_at,updated_at) VALUES (?,?,?,'x','x')").run(id, user, id);
  let n = 0;
  const log = (id, date, followUp, status = 'COMPLETED', user = 'owner') => db.prepare(
    "INSERT INTO interactions (id,user_id,contact_id,interaction_date,channel,direction,interaction_type,follow_up_date,status,created_at,updated_at) VALUES (?,?,?,?,'EMAIL','OUTBOUND','NOTE',?,?,'x','x')"
  ).run(`i${n++}`, user, id, date, followUp, status);
  for (const id of ['overdue', 'today', 'future', 'done', 'moved', 'early-note', 'cancelled']) contact(id);
  contact('theirs', 'other');

  log('overdue', '2026-12-01', '2026-12-10');
  log('overdue', '2026-12-02', '2026-12-15');
  log('today', '2026-12-20', '2027-01-01');
  log('future', '2026-12-20', '2027-01-02');
  log('done', '2026-12-01', '2026-12-10');
  log('done', '2026-12-11', null);
  log('moved', '2026-12-01', '2026-12-10');
  log('moved', '2026-12-05', '2027-02-01');
  log('early-note', '2026-12-01', '2026-12-30');
  log('early-note', '2026-12-05', null);
  log('cancelled', '2026-12-01', '2026-12-10', 'CANCELLED');
  log('theirs', '2026-12-01', '2026-12-10', 'COMPLETED', 'other');

  const rows = await dueFollowUps(env, 'owner', NOW);
  assert.deepEqual(rows.map((r) => [r.contact_id, r.follow_up_date]), [
    ['overdue', '2026-12-15'], ['early-note', '2026-12-30'], ['today', '2027-01-01'],
  ]);
});

test('days left matches the day the No Response rule closes the application', async () => {
  const { db, env } = createEnv();
  opportunity(db, 'a', 'APPLIED', '2026-12-01');
  const row = () => db.prepare("SELECT * FROM opportunities WHERE id='a'").get();
  const left = daysUntilNoResponse(row(), NOW);
  assert.equal(left, 29);
  await closeUnansweredApplications(env, 'owner', new Date(NOW.getTime() + (left - 1) * 86400000));
  assert.equal(row().status, 'APPLIED');
  await closeUnansweredApplications(env, 'owner', new Date(NOW.getTime() + left * 86400000));
  assert.equal(row().status, 'NO_RESPONSE');
  assert.equal(daysUntilNoResponse({ status: 'APPLIED', has_interview: 1, created_at: '2026-01-01' }, NOW), null);
  assert.equal(closingSoon({ no_response_in_days: 15 }), null);
  assert.equal(closingSoon({ no_response_in_days: null }), null);
  assert.equal(closingSoon({ no_response_in_days: 1 }), 'Moves to No Response in 1 day');
});

test('calendar entry is escaped, folded and an hour long', () => {
  const ics = interviewCalendar(
    { id: 'x', interview_date: '2027-01-05T05:30:00.000Z', round_title: 'Panel; final', interviewer_names: 'A. Rao, M. Iyer '.repeat(8) },
    { company: 'Northwind, Bank', jobTitle: 'Head of IT' }, NOW
  );
  assert.match(ics, /DTSTART:20270105T053000Z\r\nDTEND:20270105T063000Z/);
  assert.ok(ics.includes('SUMMARY:Interview: Northwind\\, Bank (Panel\\; final)'));
  assert.ok(ics.split('\r\n').every((line) => Buffer.byteLength(line) <= 75));
  assert.equal(interviewCalendar({ interview_date: '' }), null);
});

test('CSV quotes text and defuses formulas', () => {
  const csv = opportunitiesCsv([{ company_name: '=HYPERLINK("x")', job_title: 'Lead, "Cloud"', notes: 'two\nlines', priority: 2 }]);
  assert.ok(csv.includes('"\'=HYPERLINK(""x"")","Lead, ""Cloud""",'));
  assert.ok(csv.includes('"two\nlines"'));
});
