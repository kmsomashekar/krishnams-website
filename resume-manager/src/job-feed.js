// Job Feed API: search profile, manual import, duplicate detection, status
// changes and transfer to Opportunities. Every query is scoped to the user.

import { cityKey, normalizeText, scoreJobMatch, screenJob } from './job-matching.js';

const ROOT = '/api/v1/job-feed';
const PROFILES = `${ROOT}/profiles`;
const ITEM = /^\/api\/v1\/job-feed\/([^/]+)$/;
const ADD = /^\/api\/v1\/job-feed\/([^/]+)\/add-to-opportunity$/;

const USER_STATUSES = ['NEW', 'SAVED', 'REVIEWED', 'SKIPPED'];
const ALL_STATUSES = [...USER_STATUSES, 'ADDED_TO_OPPORTUNITIES'];
const LIST_FIELDS = ['titles', 'locations', 'employment_types', 'keywords'];
const CANDIDATE_LISTS = ['skills', 'certifications', 'industries'];

const DEFAULT_SEARCH = {
  titles: ['Head of IT', 'Head of IT & Security', 'Head - IT Infrastructure', 'Director of IT', 'Director - IT & Security', 'CISO', 'Director Cybersecurity', 'Head of GRC', 'Head of Enterprise Risk', 'Fractional CISO', 'Virtual CISO'],
  locations: ['Bengaluru', 'Chennai', 'Hyderabad', 'Pune'],
  employment_types: ['Full-time', 'Consulting', 'Fractional', 'Contract'],
  keywords: ['IT Infrastructure', 'Cybersecurity', 'Cloud', 'GRC', 'ISO 27001', 'Risk Management', 'Security Governance', 'IT Operations']
};

// Background of the application owner. Other users start with an empty one so
// that no qualification is ever assumed for them.
const OWNER_CANDIDATE = {
  years_experience: 25,
  skills: ['IT Operations', 'IT Infrastructure', 'Cloud', 'Cybersecurity', 'Information Security Governance', 'ISO 27001', 'Risk Management', 'Vendor Risk Management', 'Audit and Compliance', 'GRC'],
  certifications: ['CISM', 'CCISO', 'ISO 27001 Lead Auditor'],
  industries: []
};
const EMPTY_CANDIDATE = { years_experience: null, skills: [], certifications: [], industries: [] };

export class InputError extends Error {}

export const json = (data, headers, status = 200) => new Response(JSON.stringify({ success: true, data }), { status, headers });
export const failure = (code, message, status, headers) => new Response(JSON.stringify({ success: false, error: { code, message } }), { status, headers });
const parseJson = (value, fallback) => {
  try { return JSON.parse(value) ?? fallback; } catch (_) { return fallback; }
};

export async function readBody(request) {
  let body;
  try { body = await request.json(); } catch (_) { throw new InputError('Request payload must be a valid JSON object.'); }
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new InputError('Request payload must be a valid JSON object.');
  return body;
}

export function text(value, name, max, { required = false } = {}) {
  if (value !== undefined && value !== null && typeof value !== 'string') throw new InputError(`${name} must be text.`);
  const result = (value ?? '').trim();
  if (required && !result) throw new InputError(`${name} is required.`);
  if (result.length > max) throw new InputError(`${name} must be at most ${max} characters.`);
  return result;
}

function wholeNumber(value, name, min, max) {
  if (value === undefined || value === null || value === '') return null;
  const result = Number(value);
  if (!Number.isInteger(result) || result < min || result > max) throw new InputError(`${name} must be a whole number from ${min} to ${max}.`);
  return result;
}

function stringList(value, name) {
  if (!Array.isArray(value) || value.length > 100 || value.some((v) => typeof v !== 'string' || v.length > 200)) {
    throw new InputError(`${name} must be a list of up to 100 short text items.`);
  }
  return [...new Set(value.map((v) => v.trim()).filter(Boolean))];
}

// Only web links are stored, so a saved URL can never run script when clicked.
function webUrl(value) {
  const raw = text(value, 'Job URL', 2000);
  if (!raw) return null;
  let parsed;
  try { parsed = new URL(raw); } catch (_) { throw new InputError('Job URL must be a full http or https address.'); }
  if (!['http:', 'https:'].includes(parsed.protocol)) throw new InputError('Job URL must be a full http or https address.');
  return parsed.href;
}

const TRACKING_PARAMS = /^(utm_.*|ref|refid|referrer|source|src|trk|trackingid|gclid|fbclid|mc_cid|mc_eid|position|pagenum)$/i;

export function canonicalUrl(url) {
  if (!url) return '';
  const parsed = new URL(url);
  const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
  // A LinkedIn posting is identified by its number, however it was reached.
  if (host.endsWith('linkedin.com')) {
    const id = parsed.pathname.match(/\/jobs\/view\/(?:[^/]*?-)?(\d{6,})/)?.[1] ?? parsed.searchParams.get('currentJobId');
    if (id) return `linkedin.com/jobs/${id}`;
  }
  const params = [...parsed.searchParams].filter(([key]) => !TRACKING_PARAMS.test(key)).sort(([a], [b]) => a.localeCompare(b));
  const query = new URLSearchParams(params).toString();
  return `${host}${parsed.pathname.replace(/\/+$/, '')}${query ? `?${query}` : ''}`;
}

export const companyKey = (name) => normalizeText(name).replace(/( (private|pvt|limited|ltd|inc|llc|llp|plc|gmbh|corporation|corp))+$/g, '');

async function sha256(value) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// Same company, title and location with either the same link or the same text.
async function fingerprint(job) {
  return [companyKey(job.company_name), normalizeText(job.title), normalizeText(job.location)].join('|')
    + '|' + await sha256(normalizeText(job.description));
}

async function findDuplicate(env, userId, job, key, url) {
  const exact = await env.DB.prepare('SELECT id FROM job_feed_jobs WHERE user_id = ? AND duplicate_key = ?').bind(userId, key).first();
  if (exact) return exact;
  const { results } = await env.DB.prepare('SELECT id, title, company_name, location, source_url, description FROM job_feed_jobs WHERE user_id = ?').bind(userId).all();
  const link = canonicalUrl(url);
  const title = normalizeText(job.title);
  const company = companyKey(job.company_name);
  return results.find((other) => {
    if (companyKey(other.company_name) !== company || normalizeText(other.title) !== title) return false;
    if (link && other.source_url && canonicalUrl(other.source_url) === link) return true;
    return normalizeText(other.location) === normalizeText(job.location) && normalizeText(other.description) === normalizeText(job.description);
  }) ?? null;
}

// A full score needs the description; without one a job only gets a screen.
const assess = (job, profile) => (job.description
  ? { score: scoreJobMatch(job, profile) }
  : { score: null, screen: screenJob(job, profile) });
const assessed = (job, profile) => {
  const result = assess(job, profile);
  return result.screen
    ? { match_score: null, details: result.screen }
    : { match_score: result.score.score, details: result.score };
};

// ---------------------------------------------------------------------------
// Search profile
// ---------------------------------------------------------------------------

function presentProfile(row) {
  return {
    id: row.id,
    name: row.name,
    titles: parseJson(row.titles_json, []),
    locations: parseJson(row.locations_json, []),
    employment_types: parseJson(row.employment_types_json, []),
    keywords: parseJson(row.keywords_json, []),
    candidate: { ...EMPTY_CANDIDATE, ...parseJson(row.candidate_json, {}) },
    min_match_score: row.min_match_score,
    max_applicants: row.max_applicants,
    immediate_joiner_priority: Boolean(row.immediate_joiner_priority),
    updated_at: row.updated_at
  };
}

const selectProfile = (env, userId) => env.DB.prepare('SELECT * FROM job_search_profiles WHERE user_id = ? AND is_active = 1 LIMIT 1').bind(userId).first();

export async function loadProfile(env, userId) {
  let row = await selectProfile(env, userId);
  if (!row) {
    const owner = await env.DB.prepare('SELECT is_owner FROM users WHERE id = ?').bind(userId).first();
    const now = new Date().toISOString();
    // OR IGNORE: a concurrent first request may already have created it.
    await env.DB.prepare('INSERT OR IGNORE INTO job_search_profiles (id,user_id,name,titles_json,locations_json,employment_types_json,keywords_json,candidate_json,min_match_score,max_applicants,immediate_joiner_priority,is_active,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,80,300,1,1,?,?)')
      .bind(crypto.randomUUID(), userId, 'My Job Search', ...LIST_FIELDS.map((f) => JSON.stringify(DEFAULT_SEARCH[f])),
        JSON.stringify(owner?.is_owner ? OWNER_CANDIDATE : EMPTY_CANDIDATE), now, now)
      .run();
    row = await selectProfile(env, userId);
  }
  return presentProfile(row);
}

// Fields left out of the request keep their saved values.
function mergeProfile(current, body) {
  const next = { ...current };
  if (body.name !== undefined) next.name = text(body.name, 'Profile name', 100) || current.name;
  for (const field of LIST_FIELDS) if (body[field] !== undefined) next[field] = stringList(body[field], field);
  if (body.candidate !== undefined) {
    if (!body.candidate || typeof body.candidate !== 'object' || Array.isArray(body.candidate)) throw new InputError('candidate must be an object.');
    next.candidate = { ...current.candidate };
    for (const field of CANDIDATE_LISTS) if (body.candidate[field] !== undefined) next.candidate[field] = stringList(body.candidate[field], field);
    if (body.candidate.years_experience !== undefined) next.candidate.years_experience = wholeNumber(body.candidate.years_experience, 'Years of experience', 0, 70);
  }
  if (body.min_match_score !== undefined) next.min_match_score = wholeNumber(body.min_match_score, 'Minimum match score', 0, 100) ?? 80;
  if (body.max_applicants !== undefined) next.max_applicants = wholeNumber(body.max_applicants, 'Maximum applicants', 0, 1000000);
  if (body.immediate_joiner_priority !== undefined) next.immediate_joiner_priority = Boolean(body.immediate_joiner_priority);
  return next;
}

async function saveProfile(env, userId, body) {
  const profile = mergeProfile(await loadProfile(env, userId), body);
  const now = new Date().toISOString();
  const statements = [env.DB.prepare('UPDATE job_search_profiles SET name=?,titles_json=?,locations_json=?,employment_types_json=?,keywords_json=?,candidate_json=?,min_match_score=?,max_applicants=?,immediate_joiner_priority=?,updated_at=? WHERE id=? AND user_id=?')
    .bind(profile.name, ...LIST_FIELDS.map((f) => JSON.stringify(profile[f])), JSON.stringify(profile.candidate),
      profile.min_match_score, profile.max_applicants, profile.immediate_joiner_priority ? 1 : 0, now, profile.id, userId)];

  // Scores reflect the profile, so a profile change re-scores the feed. One
  // statement carries all the rows, which keeps within D1's per-request limits.
  const { results } = await env.DB.prepare('SELECT id,title,location,employment_type,description,applicant_count FROM job_feed_jobs WHERE user_id = ?').bind(userId).all();
  if (results.length) {
    const rows = results.map((job) => {
      const { match_score, details } = assessed(job, profile);
      return { id: job.id, score: match_score, details: JSON.stringify(details) };
    });
    statements.push(env.DB.prepare(`UPDATE job_feed_jobs SET match_score = json_extract(r.value,'$.score'), match_details_json = json_extract(r.value,'$.details') FROM json_each(?) AS r WHERE job_feed_jobs.id = json_extract(r.value,'$.id') AND job_feed_jobs.user_id = ?`)
      .bind(JSON.stringify(rows), userId));
  }
  await env.DB.batch(statements);
  return { profile: { ...profile, updated_at: now }, rescored: results.length };
}

// ---------------------------------------------------------------------------
// Jobs
// ---------------------------------------------------------------------------

function presentJob(row) {
  const { duplicate_key, match_details_json, user_id, deleted_at, ...job } = row;
  // Deleting an Opportunity clears the link, so the job can be added again.
  if (job.status === 'ADDED_TO_OPPORTUNITIES' && !job.opportunity_id) job.status = 'REVIEWED';
  return { ...job, match_details: parseJson(match_details_json, {}) };
}

async function listJobs(env, userId, params) {
  const status = params.get('status') || 'ALL';
  if (status !== 'ALL' && !ALL_STATUSES.includes(status)) throw new InputError('Invalid job status filter.');
  const query = (params.get('q') || '').trim().slice(0, 100).toLowerCase();
  const minScore = wholeNumber(params.get('min_score'), 'min_score', 0, 100) ?? 0;

  const profile = await loadProfile(env, userId);
  const { results } = await env.DB.prepare('SELECT * FROM job_feed_jobs WHERE user_id = ? AND deleted_at IS NULL ORDER BY COALESCE(match_score,0) DESC, created_at DESC').bind(userId).all();
  // Skipped jobs are shown only when asked for by status.
  const everything = results.map(presentJob);
  const all = everything.filter((job) => job.status !== 'SKIPPED');
  const jobs = everything.filter((job) =>
    (status === 'ALL' ? job.status !== 'SKIPPED' : job.status === status)
    && (!minScore || (job.match_score ?? 0) >= minScore)
    && (!query || [job.title, job.company_name, job.location].some((v) => (v || '').toLowerCase().includes(query))));
  // Crowded postings go to the bottom; the sort is otherwise unchanged.
  // Unscored jobs are ranked by their screen.
  const rank = (job) => job.match_score ?? ({ STRONG: 75, POSSIBLE: 50 }[job.match_details.screen] ?? 10);
  const sunk = (job) => (job.match_details.deprioritised ? 1 : 0);
  jobs.sort((a, b) => sunk(a) - sunk(b) || rank(b) - rank(a));
  // "Who do I know there?": Outreach contacts at the same company.
  const { results: people } = await env.DB.prepare("SELECT id, person_name, company FROM contacts WHERE user_id = ? AND COALESCE(company,'') != '' ORDER BY person_name").bind(userId).all();
  const at = new Map();
  for (const person of people) {
    const key = companyKey(person.company);
    if (key) at.set(key, [...(at.get(key) ?? []), { id: person.id, person_name: person.person_name }]);
  }
  return {
    jobs: jobs.slice(0, 300).map((job) => ({ ...job, contacts: at.get(companyKey(job.company_name)) ?? [] })),
    summary: {
      total: all.length,
      skipped: everything.length - all.length,
      new: all.filter((j) => j.status === 'NEW').length,
      saved: all.filter((j) => j.status === 'SAVED').length,
      strong: all.filter((j) => (j.match_score ?? 0) >= profile.min_match_score).length,
      unscored: all.filter((j) => j.match_score === null && j.match_details.screen === 'STRONG' && j.status === 'NEW').length,
      threshold: profile.min_match_score
    }
  };
}

async function importJob(env, userId, body, headers) {
  const job = {
    title: text(body.title, 'Job title', 300, { required: true }),
    company_name: text(body.company_name, 'Company', 300, { required: true }),
    location: text(body.location, 'Location', 300),
    employment_type: text(body.employment_type, 'Employment type', 100),
    description: text(body.description, 'Job description', 50000, { required: true }),
    applicant_count: wholeNumber(body.applicant_count, 'Applicants', 0, 1000000)
  };
  const url = webUrl(body.source_url);
  const postedDate = text(body.posted_date, 'Posted date', 40);
  if (postedDate && (!/^\d{4}-\d{2}-\d{2}$/.test(postedDate) || Number.isNaN(Date.parse(postedDate)))) throw new InputError('Posted date must use YYYY-MM-DD format.');

  const profile = await loadProfile(env, userId);
  const key = await fingerprint(job);
  const duplicate = () => failure('DUPLICATE_JOB', 'This job already exists in your Job Feed.', 409, headers);
  const found = await findDuplicate(env, userId, job, key, url);
  if (found) {
    // Importing a deleted job by hand is a request to have it back.
    const removed = await env.DB.prepare('DELETE FROM job_feed_jobs WHERE id = ? AND user_id = ? AND deleted_at IS NOT NULL RETURNING id').bind(found.id, userId).first();
    if (!removed) return duplicate();
  }

  const match = scoreJobMatch(job, profile);
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  try {
    await env.DB.prepare('INSERT INTO job_feed_jobs (id,user_id,profile_id,title,company_name,location,employment_type,source,source_url,description,posted_date,applicant_count,salary_text,match_score,match_details_json,status,duplicate_key,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
      .bind(id, userId, profile.id, job.title, job.company_name, job.location || null, job.employment_type || null, 'MANUAL', url,
        job.description, postedDate || null, job.applicant_count, text(body.salary_text, 'Salary', 200) || null,
        match.score, JSON.stringify(match), 'NEW', key, now, now)
      .run();
  } catch (error) {
    // Two identical imports at once: the unique index rejects the second.
    if (String(error?.message).includes('UNIQUE')) return duplicate();
    throw error;
  }
  return json({ id, match_score: match.score, match_details: match, created: true }, headers, 201);
}

// ---------------------------------------------------------------------------
// Discovered jobs (alert emails and career boards)
// ---------------------------------------------------------------------------

const roleKey = (job) => [companyKey(job.company_name), normalizeText(job.title), cityKey(job.location)].join('|');

// Adds the jobs that are not in the feed yet. A job already there without a
// description gains one if this copy has it. Weak title matches are stored as
// Skipped: out of the way, but never lost.
export async function addDiscoveredJobs(env, userId, source, found) {
  const profile = await loadProfile(env, userId);
  const { results } = await env.DB.prepare("SELECT id,title,company_name,location,source_url,description = '' AS bare FROM job_feed_jobs WHERE user_id = ?").bind(userId).all();
  const byRole = new Map(results.map((row) => [roleKey(row), row]));
  const byLink = new Set(results.map((row) => canonicalUrl(row.source_url)).filter(Boolean));
  const now = new Date().toISOString();
  const inserts = [];
  const updates = [];
  const tally = { added: 0, updated: 0, duplicates: 0, set_aside: 0 };

  for (const item of found) {
    const job = {
      title: item.title.slice(0, 300),
      company_name: item.company_name.slice(0, 300),
      location: (item.location || '').slice(0, 300),
      employment_type: (item.employment_type || '').slice(0, 100),
      description: (item.description || '').slice(0, 20000),
      applicant_count: null
    };
    const url = item.source_url ? new URL(item.source_url).href : null;
    const existing = item.linkOnly ? undefined : byRole.get(roleKey(job));
    const { match_score, details } = assessed(job, profile);
    if (existing && existing.bare && job.description && existing.id) {
      updates.push(env.DB.prepare("UPDATE job_feed_jobs SET description=?,match_score=?,match_details_json=?,source_url=COALESCE(source_url,?),updated_at=? WHERE id=? AND user_id=? AND description=''")
        .bind(job.description, match_score, JSON.stringify(details), url, now, existing.id, userId));
      existing.bare = 0;
      tally.updated += 1;
      continue;
    }
    if (existing || (url && byLink.has(canonicalUrl(url)))) { tally.duplicates += 1; continue; }

    const weak = details.screen === 'WEAK';
    const id = crypto.randomUUID();
    inserts.push({
      id, ...job, source_url: url, salary_text: item.salary_text || null, match_score,
      details: JSON.stringify(details), status: weak ? 'SKIPPED' : 'NEW',
      key: item.linkOnly ? `${await fingerprint(job)}|${url}` : await fingerprint(job)
    });
    if (!item.linkOnly) byRole.set(roleKey(job), { bare: job.description ? 0 : 1 });
    if (url) byLink.add(canonicalUrl(url));
    if (weak) tally.set_aside += 1; else tally.added += 1;
  }

  const statements = [...updates];
  if (inserts.length) {
    const field = (name) => `json_extract(value,'$.${name}')`;
    statements.push(env.DB.prepare(`INSERT OR IGNORE INTO job_feed_jobs (id,user_id,profile_id,title,company_name,location,employment_type,source,source_url,description,salary_text,match_score,match_details_json,status,duplicate_key,created_at,updated_at) SELECT ${field('id')},?,?,${field('title')},${field('company_name')},NULLIF(${field('location')},''),NULLIF(${field('employment_type')},''),?,${field('source_url')},${field('description')},${field('salary_text')},${field('match_score')},${field('details')},${field('status')},${field('key')},?,? FROM json_each(?)`)
      .bind(userId, profile.id, source, now, now, JSON.stringify(inserts)));
  }
  if (statements.length) await env.DB.batch(statements);
  return tally;
}

// Pasting the description of a job turns its screen into a full score.
async function setDescription(env, userId, id, body, headers) {
  const description = text(body.description, 'Job description', 50000, { required: true });
  const job = await findJob(env, userId, id);
  if (!job) return failure('NOT_FOUND', 'Job not found.', 404, headers);
  if (job.opportunity_id) return failure('CONFLICT', 'This job is already in Opportunities; update it there.', 409, headers);
  const match = scoreJobMatch({ ...job, description }, await loadProfile(env, userId));
  await env.DB.prepare('UPDATE job_feed_jobs SET description=?,match_score=?,match_details_json=?,updated_at=? WHERE id=? AND user_id=?')
    .bind(description, match.score, JSON.stringify(match), new Date().toISOString(), id, userId).run();
  return json({ id, match_score: match.score, match_details: match }, headers);
}

const findJob = (env, userId, id) => env.DB.prepare('SELECT * FROM job_feed_jobs WHERE id = ? AND user_id = ? AND deleted_at IS NULL').bind(id, userId).first();

// The row is kept, hidden, so the same job is not added again. An Opportunity
// made from it is not touched.
async function deleteJob(env, userId, id, headers) {
  if (!await findJob(env, userId, id)) return failure('NOT_FOUND', 'Job not found.', 404, headers);
  const now = new Date().toISOString();
  await env.DB.prepare('UPDATE job_feed_jobs SET deleted_at=?,updated_at=? WHERE id=? AND user_id=?').bind(now, now, id, userId).run();
  return json({ id, deleted: true }, headers);
}

async function setStatus(env, userId, id, body, headers) {
  if (!USER_STATUSES.includes(body.status)) throw new InputError(`Status must be one of ${USER_STATUSES.join(', ')}.`);
  const job = await findJob(env, userId, id);
  if (!job) return failure('NOT_FOUND', 'Job not found.', 404, headers);
  if (job.opportunity_id) return failure('CONFLICT', 'This job is already in Opportunities; update it there.', 409, headers);
  await env.DB.prepare('UPDATE job_feed_jobs SET status=?,updated_at=? WHERE id=? AND user_id=? AND opportunity_id IS NULL')
    .bind(body.status, new Date().toISOString(), id, userId).run();
  return json({ id, status: body.status }, headers);
}

async function addToOpportunities(env, userId, id, headers) {
  const job = await findJob(env, userId, id);
  if (!job) return failure('NOT_FOUND', 'Job not found.', 404, headers);
  const already = (opportunityId) => json({ opportunity_id: opportunityId, already_added: true }, headers);
  if (job.opportunity_id) return already(job.opportunity_id);

  const { results: companies } = await env.DB.prepare('SELECT id, name FROM companies WHERE user_id = ? ORDER BY created_at').bind(userId).all();
  const existing = companies.find((c) => companyKey(c.name) === companyKey(job.company_name));
  const companyId = existing?.id ?? crypto.randomUUID();
  const opportunityId = crypto.randomUUID();
  const now = new Date().toISOString();
  // Every statement re-checks that the job is still unlinked. D1 runs a batch
  // as one transaction, so a double click creates only one Opportunity.
  const unlinked = 'EXISTS (SELECT 1 FROM job_feed_jobs WHERE id = ? AND user_id = ? AND opportunity_id IS NULL)';
  const statements = [];
  if (!existing) {
    statements.push(env.DB.prepare(`INSERT INTO companies (id,user_id,name,website,location,notes,created_at) SELECT ?,?,?,NULL,?,NULL,? WHERE ${unlinked}`)
      .bind(companyId, userId, job.company_name, job.location, now, id, userId));
  }
  statements.push(
    env.DB.prepare(`INSERT INTO opportunities (id,user_id,company_id,resume_version_id,job_title,status,priority,application_url,date_identified,date_applied,notes,created_at,updated_at) SELECT ?,?,?,NULL,?,'CONSIDERING',3,?,?,NULL,?,?,? WHERE ${unlinked}`)
      .bind(opportunityId, userId, companyId, job.title, job.source_url, now.slice(0, 10),
        job.match_score === null ? 'Imported from Job Feed without a description.' : `Imported from Job Feed. Match score: ${job.match_score}%.`, now, now, id, userId),
    ...(job.description ? [env.DB.prepare(`INSERT INTO job_descriptions (id,opportunity_id,raw_text,extracted_skills,created_at) SELECT ?,?,?,NULL,? WHERE ${unlinked}`)
      .bind(crypto.randomUUID(), opportunityId, job.description, now, id, userId)] : []),
    env.DB.prepare("UPDATE job_feed_jobs SET status='ADDED_TO_OPPORTUNITIES',opportunity_id=?,updated_at=? WHERE id=? AND user_id=? AND opportunity_id IS NULL")
      .bind(opportunityId, now, id, userId)
  );
  await env.DB.batch(statements);

  const linked = (await findJob(env, userId, id))?.opportunity_id;
  if (linked !== opportunityId) return already(linked);
  return json({ opportunity_id: opportunityId, company_reused: Boolean(existing), created: true }, headers, 201);
}

// Returns a Response for Job Feed paths and null for everything else.
export async function handleJobFeed(request, env, userId, headers) {
  const url = new URL(request.url);
  const { pathname } = url;
  const method = request.method.toUpperCase();
  if (pathname !== ROOT && !pathname.startsWith(`${ROOT}/`)) return null;
  if (!userId) return failure('UNAUTHORIZED', 'Authentication required.', 401, headers);

  try {
    if (pathname === PROFILES) {
      if (method === 'GET') return json({ profile: await loadProfile(env, userId) }, headers);
      if (method === 'PUT') return json(await saveProfile(env, userId, await readBody(request)), headers);
    } else if (pathname === ROOT) {
      if (method === 'GET') return json(await listJobs(env, userId, url.searchParams), headers);
      if (method === 'POST') return await importJob(env, userId, await readBody(request), headers);
    } else if (ADD.test(pathname)) {
      if (method === 'POST') return await addToOpportunities(env, userId, pathname.match(ADD)[1], headers);
    } else if (ITEM.test(pathname)) {
      if (method === 'DELETE') return await deleteJob(env, userId, pathname.match(ITEM)[1], headers);
      if (method === 'PATCH') {
        const body = await readBody(request);
        const change = body.description === undefined ? setStatus : setDescription;
        return await change(env, userId, pathname.match(ITEM)[1], body, headers);
      }
    }
    return failure('NOT_FOUND', 'Endpoint not found.', 404, headers);
  } catch (error) {
    if (error instanceof InputError) return failure('INVALID_INPUT', error.message, 400, headers);
    throw error;
  }
}
