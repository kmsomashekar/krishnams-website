// The morning email: new Job Feed matches, follow-ups due, interviews in the
// next two days and applications about to move to No Response. It is sent to
// the owner only, and only when there is something to report.

import { dueFollowUps } from './follow-ups.js';
import { daysUntilNoResponse } from './no-response.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const APP_URL = 'https://jobsearch.krishnams.com';

export async function buildDigest(env, userId, now = new Date()) {
  const all = async (sql, ...args) => (await env.DB.prepare(sql).bind(...args).all()).results;
  const jobs = await all(
    "SELECT title, company_name, location, match_score FROM job_feed_jobs WHERE user_id = ? AND status = 'NEW' AND deleted_at IS NULL AND created_at >= ? ORDER BY COALESCE(match_score,0) DESC",
    userId, new Date(now.getTime() - DAY_MS).toISOString());
  const interviews = await all(
    `SELECT i.interview_date, i.round_title, o.job_title, c.name AS company_name FROM interviews i
     JOIN opportunities o ON o.id = i.opportunity_id JOIN companies c ON c.id = o.company_id
     WHERE o.user_id = ? AND i.status = 'SCHEDULED' AND i.interview_date >= ? AND i.interview_date <= ? ORDER BY i.interview_date`,
    userId, now.toISOString(), new Date(now.getTime() + 2 * DAY_MS).toISOString());
  const followUps = await dueFollowUps(env, userId, now);
  const closing = (await all(
    `SELECT o.job_title, o.status, o.date_applied, o.created_at, o.updated_at, c.name AS company_name,
            EXISTS (SELECT 1 FROM interviews i WHERE i.opportunity_id = o.id) AS has_interview
     FROM opportunities o JOIN companies c ON c.id = o.company_id WHERE o.user_id = ? AND o.status = 'APPLIED'`, userId))
    .map((row) => ({ ...row, days: daysUntilNoResponse(row, now) }))
    .filter((row) => row.days !== null && row.days > 0 && row.days <= 7);

  if (!jobs.length && !interviews.length && !followUps.length && !closing.length) return null;

  const when = (value) => new Date(value).toLocaleString('en-GB', { timeZone: 'Asia/Kolkata', weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const section = (title, rows) => (rows.length ? [title, ...rows.map((row) => `- ${row}`), ''] : []);
  const body = [
    ...section('Interviews in the next two days (India time)', interviews.map((i) => `${when(i.interview_date)}: ${i.company_name}, ${i.job_title} (${i.round_title})`)),
    ...section('Follow-ups due', followUps.map((f) => `${f.person_name}${f.company ? `, ${f.company}` : ''} (due ${f.follow_up_date})`)),
    ...section(`New jobs since yesterday (${jobs.length})`, jobs.slice(0, 10).map((j) => `${j.title}, ${j.company_name}${j.location ? `, ${j.location}` : ''}${j.match_score === null ? '' : ` (${j.match_score}%)`}`)),
    ...section('Moving to No Response soon', closing.map((c) => `${c.company_name}, ${c.job_title} (${c.days} ${c.days === 1 ? 'day' : 'days'} left)`)),
    APP_URL
  ].join('\n');
  const counts = [[interviews.length, 'interviews'], [followUps.length, 'follow-ups'], [jobs.length, 'new jobs'], [closing.length, 'closing']]
    .filter(([n]) => n).map(([n, label]) => `${label}: ${n}`).join(', ');
  return { subject: `Job search today. ${counts}`, text: body };
}

const findOwner = (env) => env.DB.prepare('SELECT id, email FROM users WHERE is_owner = 1 LIMIT 1').bind().first();

// `test` sends even when there is nothing to report, to prove delivery works.
export async function sendDigest(env, { test = false, now = new Date() } = {}) {
  if (!env.DIGEST_EMAIL || !env.DIGEST_FROM) return { sent: false, reason: 'Email is not set up on this deployment.' };
  const owner = await findOwner(env);
  if (!owner?.email) return { sent: false, reason: 'No owner account was found.' };
  const digest = await buildDigest(env, owner.id, now)
    ?? (test ? { subject: 'Job search: test email', text: `Your daily email is working. There is nothing to report today.\n\n${APP_URL}` } : null);
  if (!digest) return { sent: false, reason: 'Nothing to report.' };
  await env.DIGEST_EMAIL.send({ from: env.DIGEST_FROM, to: env.DIGEST_TO || owner.email, ...digest });
  return { sent: true, to: env.DIGEST_TO || owner.email };
}

export async function handleDigestTest(request, env, userId, headers) {
  if (new URL(request.url).pathname !== '/api/v1/digest/test' || request.method !== 'POST') return null;
  const reply = (body, status) => new Response(JSON.stringify(body), { status, headers });
  const owner = await findOwner(env);
  if (!userId || owner?.id !== userId) return reply({ success: false, error: { code: 'FORBIDDEN', message: 'Only the owner can send the daily email.' } }, 403);
  try {
    const result = await sendDigest(env, { test: true });
    if (result.sent) return reply({ success: true, data: result }, 200);
    return reply({ success: false, error: { code: 'EMAIL_NOT_SENT', message: result.reason } }, 409);
  } catch (error) {
    return reply({ success: false, error: { code: 'EMAIL_NOT_SENT', message: `Cloudflare could not send it: ${error.code || error.message}` } }, 502);
  }
}
