// API for the Job Feed's sources: the alert forwarding address and the
// employer career boards. Every query is scoped to the user.

import { InputError, addDiscoveredJobs, companyKey, failure, json, loadProfile, readBody, text } from './job-feed.js';
import { PROVIDERS, SLUG, listBoard } from './job-boards.js';
import { normalizeText, screenJob } from './job-matching.js';

const ROOT = '/api/v1/job-feed';
const MAILBOX = `${ROOT}/mailbox`;
const BOARDS = `${ROOT}/boards`;
const BOARD = /^\/api\/v1\/job-feed\/boards\/([^/]+)$/;
const REFRESH = /^\/api\/v1\/job-feed\/boards\/([^/]+)\/refresh$/;

const MAX_BOARDS = 40;
// Descriptions fetched per refresh, which keeps within the Worker's request limit.
const MAX_PER_REFRESH = 20;

async function mailbox(env, userId) {
  const select = () => env.DB.prepare('SELECT * FROM job_feed_mailboxes WHERE user_id = ?').bind(userId).first();
  let row = await select();
  if (!row) {
    const token = 'jobs-' + [...crypto.getRandomValues(new Uint8Array(12))].map((b) => b.toString(16).padStart(2, '0')).join('');
    await env.DB.prepare('INSERT OR IGNORE INTO job_feed_mailboxes (token,user_id,created_at) VALUES (?,?,?)').bind(token, userId, new Date().toISOString()).run();
    row = await select();
  }
  return {
    address: env.JOB_ALERT_DOMAIN ? `${row.token}@${env.JOB_ALERT_DOMAIN}` : null,
    confirm_code: row.confirm_code,
    confirm_url: row.confirm_url,
    last_received_at: row.last_received_at,
    last_result: row.last_result
  };
}

const listBoards = async (env, userId) => (await env.DB.prepare('SELECT id,provider,slug,company_name,last_checked_at,last_result FROM job_feed_boards WHERE user_id = ? ORDER BY company_name').bind(userId).all()).results;

async function addBoard(env, userId, body, headers) {
  const provider = text(body.provider, 'Provider', 30, { required: true });
  const slug = text(body.slug, 'Board name', 80, { required: true });
  const company = text(body.company_name, 'Company', 300, { required: true });
  if (!PROVIDERS.includes(provider)) throw new InputError(`Provider must be one of ${PROVIDERS.join(', ')}.`);
  if (!SLUG.test(slug)) throw new InputError('Board name may only contain letters, numbers, dots, dashes and underscores.');
  const boards = await listBoards(env, userId);
  if (boards.some((b) => b.provider === provider && b.slug === slug)) return failure('DUPLICATE_BOARD', 'You already follow this board.', 409, headers);
  if (boards.length >= MAX_BOARDS) throw new InputError(`You can follow up to ${MAX_BOARDS} boards.`);
  const id = crypto.randomUUID();
  await env.DB.prepare('INSERT INTO job_feed_boards (id,user_id,provider,slug,company_name,created_at) VALUES (?,?,?,?,?,?)')
    .bind(id, userId, provider, slug, company, new Date().toISOString()).run();
  return json({ id }, headers, 201);
}

// One board per request, so a long list never exceeds the Worker's limits.
async function refreshBoard(env, userId, id, headers, fetcher) {
  const board = await env.DB.prepare('SELECT * FROM job_feed_boards WHERE id = ? AND user_id = ?').bind(id, userId).first();
  if (!board) return failure('NOT_FOUND', 'Board not found.', 404, headers);
  const record = (result) => env.DB.prepare('UPDATE job_feed_boards SET last_checked_at=?,last_result=? WHERE id=? AND user_id=?')
    .bind(new Date().toISOString(), result, id, userId).run();

  let listed;
  try {
    listed = await listBoard(board.provider, board.slug, fetcher);
  } catch (error) {
    await record(error.message);
    return failure('BOARD_UNAVAILABLE', error.message, 502, headers);
  }

  // Only titles worth a look, and only those the feed does not already describe.
  const profile = await loadProfile(env, userId);
  const { results } = await env.DB.prepare("SELECT title,company_name,source_url FROM job_feed_jobs WHERE user_id = ? AND (description <> '' OR deleted_at IS NOT NULL)").bind(userId).all();
  const knownLinks = new Set(results.map((r) => r.source_url));
  const company = companyKey(board.company_name);
  const knownTitles = new Set(results.filter((r) => companyKey(r.company_name) === company).map((r) => normalizeText(r.title)));
  const wanted = listed.filter((job) => screenJob(job, profile).screen !== 'WEAK'
    && !knownLinks.has(job.source_url) && !knownTitles.has(normalizeText(job.title)));

  const found = [];
  for (const job of wanted.slice(0, MAX_PER_REFRESH)) {
    let description = '';
    try { description = await job.describe(); } catch (_) { /* keep the job, screened only */ }
    const { describe, ...details } = job;
    found.push({ ...details, company_name: board.company_name, description });
  }
  const tally = await addDiscoveredJobs(env, userId, board.provider.toUpperCase(), found);
  const remaining = Math.max(0, wanted.length - MAX_PER_REFRESH);
  const summary = `${listed.length} India openings, ${tally.added + tally.updated} added${remaining ? `, ${remaining} more on the next check` : ''}.`;
  await record(summary);
  return json({ ...tally, remaining, summary }, headers);
}

// Returns a Response for source paths and null for everything else.
export async function handleJobSources(request, env, userId, headers, fetcher) {
  const { pathname } = new URL(request.url);
  const method = request.method.toUpperCase();
  const isSource = pathname === MAILBOX || pathname === BOARDS || pathname.startsWith(`${BOARDS}/`);
  if (!isSource) return null;
  if (!userId) return failure('UNAUTHORIZED', 'Authentication required.', 401, headers);

  try {
    if (pathname === MAILBOX && method === 'GET') return json({ mailbox: await mailbox(env, userId) }, headers);
    if (pathname === BOARDS) {
      if (method === 'GET') return json({ boards: await listBoards(env, userId) }, headers);
      if (method === 'POST') return await addBoard(env, userId, await readBody(request), headers);
    }
    if (REFRESH.test(pathname) && method === 'POST') return await refreshBoard(env, userId, pathname.match(REFRESH)[1], headers, fetcher);
    if (BOARD.test(pathname) && method === 'DELETE') {
      await env.DB.prepare('DELETE FROM job_feed_boards WHERE id = ? AND user_id = ?').bind(pathname.match(BOARD)[1], userId).run();
      return json({ deleted: true }, headers);
    }
    return failure('NOT_FOUND', 'Endpoint not found.', 404, headers);
  } catch (error) {
    if (error instanceof InputError) return failure('INVALID_INPUT', error.message, 400, headers);
    throw error;
  }
}
