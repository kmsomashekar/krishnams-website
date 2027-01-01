// Job alert emails and employer career boards. All samples are made up, shaped
// like the real alert layouts.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createEnv, call } from './helpers.mjs';
import { jobLink, parseJobAlert, receiveJobAlert } from '../src/job-alerts.js';
import { handleJobSources } from '../src/job-sources.js';
import { handleJobFeed } from '../src/job-feed.js';
import { listBoard } from '../src/job-boards.js';
import { jobs } from './fixtures/job-samples.mjs';

const linkedin = `Hi Sam,
Acme is hiring for a Head of IT role. This is based on your alert for “head of it”.
Head of IT
Acme
Bengaluru
Fast growing
View job: https://www.linkedin.com/comm/jobs/view/4000000001/?trackingId=abc&otpToken=secret

---------------------------------------------------------

Software Engineer
Globex
Pune

6 connections
View job: https://www.linkedin.com/comm/jobs/view/4000000002/?otpToken=secret

---------------------------------------------------------

See all jobs on LinkedIn: https://www.linkedin.com/comm/jobs/search-results/?keywords=x`;

const indeed = `Indeed Job Alert
2 new vacancies in India

See matching results on Indeed: https://in.indeed.com/jobs?q=x

Director of IT
Initech - Pune, Maharashtra
₹20,00,000 - ₹30,00,000 a year
Easily apply
Lead the IT function.
Just posted
https://in.indeed.com/rc/clk/dl?jk=abc123&tk=secret&alid=secret`;

const hiristList = '<p>Hello</p><ul><li>30/12 - <a href="https://postoffice.hirist.com/CL0/https:%2F%2Fwww.hirist.com%2Fj%2Fhooli-director-it-1%3Fref=x%26jsAuth=secret/1/abc=452">[PREMIUM]: Hooli - Director - IT Infrastructure (15-24 yrs)</a> - Bangalore </li></ul>';
const cards = (href) => `<a href="${href}"><img src="logo.png"></a><a href="${href}"><p>Chief Information Security Officer <span>☆</span></p><p>Umbrella &nbsp;·&nbsp; 15-20 Yrs &nbsp;·&nbsp; Chennai</p></a><a href="${href}">Apply Now</a>`;
const iimjobs = cards('https://cm.iimjobs.com?data=x&amp;redirect=https%3A%2F%2Fwww.iimjobs.com%2Fj%2Fumbrella-ciso-2%3Fref%3Dep')
  + '<a href="https://www.iimjobs.com/one-click-apply?jobId=2&amp;jsAuth=secret">Apply</a>';
const naukri = '<a href="https://www.naukri.com/jd/job-listings-head-it-stark-3?src=x&uid=9"><table><tr><td><a href="https://www.naukri.com/jd/job-listings-head-it-stark-3?src=x">Head IT &amp; Security</a></td></tr><tr><td>Stark</td><td><a href="https://www.ambitionbox.com/r">4.0</a></td></tr><tr><td>Hybrid - Hyderabad</td></tr></table></a>';

test('each alert layout is read into jobs with clean links', () => {
  const read = (from, body) => parseJobAlert({ from, ...body }).jobs;
  assert.deepEqual(read('jobalerts-noreply@linkedin.com', { text: linkedin.replace(/\n/g, '\r\n') }).map((j) => [j.title, j.company_name, j.location, j.source_url]), [
    ['Head of IT', 'Acme', 'Bengaluru', 'https://www.linkedin.com/jobs/view/4000000001/'],
    ['Software Engineer', 'Globex', 'Pune', 'https://www.linkedin.com/jobs/view/4000000002/']
  ]);
  const [digest] = read('donotreply@jobalert.indeed.com', { text: indeed });
  assert.deepEqual([digest.title, digest.company_name, digest.location, digest.source_url], ['Director of IT', 'Initech', 'Pune, Maharashtra', 'https://in.indeed.com/viewjob?jk=abc123']);
  assert.match(digest.salary_text, /₹20/);
  const [single] = read('donotreply@match.indeed.com', { text: 'Hi,\n\nIt looks like your background could be a match for this job.\n\nSenior Director - Infrastructure\nWayne Corp\nBengaluru, Karnataka\nWork setting: Office\n\nView job: https://cts.indeed.com/v3/secret' });
  assert.equal(single.company_name, 'Wayne Corp');
  assert.doesNotMatch(single.source_url, /cts\./);
  assert.deepEqual(read('info@hirist.com', { html: hiristList }), [{ company_name: 'Hooli', title: 'Director - IT Infrastructure', location: 'Bangalore', source_url: 'https://www.hirist.com/j/hooli-director-it-1' }]);
  assert.deepEqual(read('info@iimjobs.com', { html: iimjobs }), [{ title: 'Chief Information Security Officer', company_name: 'Umbrella', location: 'Chennai', source_url: 'https://www.iimjobs.com/j/umbrella-ciso-2' }]);
  assert.deepEqual(read('naukrialerts@naukri.com', { html: naukri }), [{ title: 'Head IT & Security', company_name: 'Stark', location: 'Hybrid - Hyderabad', source_url: 'https://www.naukri.com/jd/job-listings-head-it-stark-3' }]);
  assert.equal(parseJobAlert({ from: 'someone@example.com', text: linkedin }), null);
});

test('only job pages on the known sites are accepted as links', () => {
  for (const href of ['javascript:alert(1)', 'https://evil.example/j/x', 'https://www.iimjobs.com/one-click-apply?jobId=1', 'https://cm.iimjobs.com?data=x', 'not a url']) {
    assert.equal(jobLink(href), null, href);
  }
});

const mime = (from, subject, type, body) => `From: <${from}>\r\nSubject: ${subject}\r\nContent-Type: ${type}; charset=utf-8\r\n\r\n${body}`;
const deliver = async (env, to, raw) => {
  const message = { to, raw, rawSize: raw.length, rejected: null, setReject(reason) { this.rejected = reason; } };
  await receiveJobAlert(message, env);
  return message;
};
const sources = async (env, user, method, path, body, fetcher) => {
  const request = new Request(`http://localhost${path}`, { method, body: body && JSON.stringify(body) });
  const response = await handleJobSources(request, env, user, new Headers(), fetcher);
  return { status: response.status, ...(await response.json()) };
};
const feed = async (env, user) => (await call(env, user, 'GET', '/api/v1/job-feed')).data;
const address = async (env, user) => (await sources(env, user, 'GET', '/api/v1/job-feed/mailbox')).data.mailbox.address;
const withDomain = () => { const made = createEnv(); made.env.JOB_ALERT_DOMAIN = 'example.com'; return made; };

test('a forwarded alert lands in the right feed, screened and de-duplicated', async () => {
  const { env } = withDomain();
  const to = await address(env, 'owner');
  assert.match(to, /^jobs-[0-9a-f]{24}@example\.com$/);
  assert.equal(await address(env, 'owner'), to);
  const raw = mime('jobalerts-noreply@linkedin.com', 'Jobs', 'text/plain', linkedin);
  assert.equal((await deliver(env, to, raw)).rejected, null);
  await deliver(env, to, raw);
  const data = await feed(env, 'owner');
  assert.equal(data.jobs.length, 1);
  const [head] = data.jobs;
  const [engineer] = (await call(env, 'owner', 'GET', '/api/v1/job-feed?status=SKIPPED')).data.jobs;
  assert.deepEqual([head.title, head.match_score, head.match_details.screen, head.status, head.source], ['Head of IT', null, 'STRONG', 'NEW', 'LINKEDIN']);
  assert.deepEqual([engineer.match_details.screen, engineer.status], ['WEAK', 'SKIPPED']);
  assert.equal(data.summary.unscored, 1);
  assert.equal((await feed(env, 'other')).jobs.length, 0);
});

test('the same role from another site under another city spelling is not added twice', async () => {
  const { env, db } = withDomain();
  const to = await address(env, 'owner');
  await deliver(env, to, mime('jobalerts-noreply@linkedin.com', 'Jobs', 'text/plain', linkedin));
  await deliver(env, to, mime('info@iimjobs.com', 'Jobs', 'text/html', '<a href="https://www.iimjobs.com/j/acme-head-of-it-9"><p>Head of IT</p><p>Acme Pvt Ltd · 15 Yrs · Bangalore</p></a>'));
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM job_feed_jobs').get().n, 2);
});

test('unknown addresses and senders add nothing, and Gmail confirmation is shown', async () => {
  const { env } = withDomain();
  const to = await address(env, 'owner');
  assert.ok((await deliver(env, 'jobs-000000000000000000000000@example.com', 'x')).rejected);
  assert.ok((await deliver(env, 'hello@example.com', 'x')).rejected);
  await deliver(env, to, mime('someone@example.com', 'Hi', 'text/plain', linkedin));
  assert.equal((await feed(env, 'owner')).jobs.length, 0);
  await deliver(env, to, mime('forwarding-noreply@google.com', 'Gmail Forwarding Confirmation', 'text/plain', 'Confirmation code: 123456789\r\nhttps://mail-settings.google.com/mail/vf-abc123\r\n'));
  const box = (await sources(env, 'owner', 'GET', '/api/v1/job-feed/mailbox')).data.mailbox;
  assert.deepEqual([box.confirm_code, box.confirm_url], ['123456789', 'https://mail-settings.google.com/mail/vf-abc123']);
});

test('older alerts forwarded together as attachments are all read', async () => {
  const { env, db } = withDomain();
  const to = await address(env, 'owner');
  const inner = [
    mime('jobalerts-noreply@linkedin.com', 'Jobs', 'text/plain', linkedin),
    mime('info@iimjobs.com', 'Jobs', 'text/html', iimjobs),
    mime('naukrialerts@naukri.com', 'Jobs', 'text/html', naukri),
    mime('friend@example.com', 'Hi', 'text/plain', 'hello')
  ];
  const parts = inner.map((eml) => `--b\r\nContent-Type: message/rfc822\r\nContent-Disposition: attachment; filename="a.eml"\r\n\r\n${eml}\r\n`).join('');
  await deliver(env, to, `From: <me@example.com>\r\nSubject: Fwd\r\nContent-Type: multipart/mixed; boundary=b\r\n\r\n--b\r\nContent-Type: text/plain\r\n\r\nalerts\r\n${parts}--b--\r\n`);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM job_feed_jobs').get().n, 4);
  const box = (await sources(env, 'owner', 'GET', '/api/v1/job-feed/mailbox')).data.mailbox;
  assert.match(box.last_result, /LINKEDIN: 1 new.*IIMJOBS.*NAUKRI.*1 attached email/);
});

const wrap = (url) => `https://www.google.com/url?rct=j&amp;sa=t&amp;url=${encodeURIComponent(url)}&amp;ct=ga&amp;usg=x`;
const hit = (url, title, snippet) => `<tr><td><a href="${wrap(url)}"><span>${title}</span></a><div><a href="https://www.google.com/alerts/share?url=x">LinkedIn</a></div><div>${snippet}</div></td></tr>`;
const googleAlert = '<table>'
  + hit('https://www.linkedin.com/posts/jane-doe_hiring-activity-1?utm=x', 'Jane Doe on <b>LinkedIn</b>: We are hiring', 'Looking for a <b>Head of IT</b> in Bangalore.')
  + hit('https://in.linkedin.com/posts/sam_ciso-activity-2', "Sam's Post - LinkedIn", 'We need a CISO.')
  + hit('https://news.example.com/story', 'Quarterly results announced', 'Nothing about jobs.')
  + '</table><a href="https://www.google.com/alerts/feedback?x=1">Flag as irrelevant</a>';

test('Google Alert results become screened jobs, one per post', async () => {
  const { env } = withDomain();
  const to = await address(env, 'owner');
  const raw = mime('googlealerts-noreply@google.com', 'Google Alert - hiring', 'text/html', googleAlert);
  await deliver(env, to, raw);
  await deliver(env, to, raw);
  const found = (await feed(env, 'owner')).jobs.map((j) => [j.title, j.company_name, j.location, j.source_url, j.match_details.screen]).sort();
  assert.deepEqual(found, [
    ['CISO', 'Post by Sam', null, 'https://in.linkedin.com/posts/sam_ciso-activity-2', 'STRONG'],
    ['Head of IT', 'Post by Jane Doe', 'Bangalore', 'https://www.linkedin.com/posts/jane-doe_hiring-activity-1', 'STRONG']
  ]);
});

test('a deleted job stays gone through later alerts, and skipped jobs are hidden', async () => {
  const { env } = withDomain();
  const to = await address(env, 'owner');
  const raw = mime('jobalerts-noreply@linkedin.com', 'Jobs', 'text/plain', linkedin);
  await deliver(env, to, raw);
  const listed = await feed(env, 'owner');
  assert.deepEqual([listed.jobs.map((j) => j.title), listed.summary.total, listed.summary.skipped], [['Head of IT'], 1, 1]);
  assert.equal((await call(env, 'owner', 'GET', '/api/v1/job-feed?status=SKIPPED')).data.jobs.length, 1);

  const path = `/api/v1/job-feed/${listed.jobs[0].id}`;
  assert.equal((await call(env, 'other', 'DELETE', path)).status, 404);
  assert.equal((await call(env, 'owner', 'DELETE', path)).status, 200);
  await deliver(env, to, raw);
  assert.equal((await feed(env, 'owner')).jobs.length, 0);
  assert.equal((await call(env, 'owner', 'PATCH', path, { status: 'SAVED' })).status, 404);

  // Importing it by hand brings it back.
  const manual = { title: 'Head of IT', company_name: 'Acme', location: 'Bengaluru', description: jobs.ciso.description, source_url: 'https://www.linkedin.com/jobs/view/4000000001/' };
  assert.equal((await call(env, 'owner', 'POST', '/api/v1/job-feed', manual)).status, 201);
  assert.equal((await feed(env, 'owner')).jobs.length, 1);
});

test('pasting a description scores the job, and a profile change keeps screens unscored', async () => {
  const { env, db } = withDomain();
  await deliver(env, await address(env, 'owner'), mime('jobalerts-noreply@linkedin.com', 'Jobs', 'text/plain', linkedin));
  const [head] = (await feed(env, 'owner')).jobs;
  const [engineer] = (await call(env, 'owner', 'GET', '/api/v1/job-feed?status=SKIPPED')).data.jobs;
  const opened = await call(env, 'owner', 'POST', `/api/v1/job-feed/${engineer.id}/add-to-opportunity`);
  assert.equal(opened.status, 201);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM job_descriptions').get().n, 0);
  assert.equal((await call(env, 'other', 'PATCH', `/api/v1/job-feed/${head.id}`, { description: 'x' })).status, 404);
  const scored = await call(env, 'owner', 'PATCH', `/api/v1/job-feed/${head.id}`, { description: jobs.ciso.description });
  assert.ok(scored.data.match_score > 0);
  await call(env, 'owner', 'PUT', '/api/v1/job-feed/profiles', { titles: ['CISO'] });
  const skipped = (await call(env, 'owner', 'GET', '/api/v1/job-feed?status=SKIPPED')).data.jobs;
  const after = [...(await feed(env, 'owner')).jobs, ...skipped];
  assert.equal(typeof after.find((j) => j.id === head.id).match_score, 'number');
  assert.equal(after.find((j) => j.id === engineer.id).match_score, null);
});

const reply = (body, status = 200) => new Response(JSON.stringify(body), { status });
const greenhouse = async (url) => {
  assert.ok(url.startsWith('https://boards-api.greenhouse.io/v1/boards/acme/jobs'));
  if (url.endsWith('/jobs')) {
    return reply({ jobs: [
      { id: 1, title: 'Head of IT', location: { name: 'Bangalore, India' }, absolute_url: 'https://boards.example/1' },
      { id: 2, title: 'Software Engineer', location: { name: 'Pune, India' }, absolute_url: 'https://boards.example/2' },
      { id: 3, title: 'CISO', location: { name: 'London' }, absolute_url: 'https://boards.example/3' }
    ] });
  }
  return reply({ content: '&lt;p&gt;Lead IT operations.&lt;/p&gt;&lt;ul&gt;&lt;li&gt;ISO 27001&lt;/li&gt;&lt;/ul&gt;' });
};

test('a career board adds relevant India roles with descriptions, and fills in alert jobs', async () => {
  const { env } = withDomain();
  await deliver(env, await address(env, 'owner'), mime('jobalerts-noreply@linkedin.com', 'Jobs', 'text/plain', linkedin));
  const added = await sources(env, 'owner', 'POST', '/api/v1/job-feed/boards', { provider: 'greenhouse', slug: 'acme', company_name: 'Acme' });
  assert.equal(added.status, 201);
  const path = `/api/v1/job-feed/boards/${added.data.id}/refresh`;
  assert.equal((await sources(env, 'other', 'POST', path, undefined, greenhouse)).status, 404);
  const first = await sources(env, 'owner', 'POST', path, undefined, greenhouse);
  assert.deepEqual([first.data.added, first.data.updated], [0, 1]);
  const head = (await feed(env, 'owner')).jobs.find((j) => j.title === 'Head of IT');
  assert.equal(head.description, 'Lead IT operations.\n- ISO 27001');
  assert.equal(typeof head.match_score, 'number');
  const again = await sources(env, 'owner', 'POST', path, undefined, greenhouse);
  assert.deepEqual([again.data.added, again.data.updated], [0, 0]);
  const broken = await sources(env, 'owner', 'POST', path, undefined, async () => reply({}, 404));
  assert.equal(broken.status, 502);
});

test('board names cannot redirect the request, and every source endpoint needs a user', async () => {
  const { env } = withDomain();
  for (const slug of ['../x', 'a/b', 'a?b', '.hidden', '']) {
    assert.equal((await sources(env, 'owner', 'POST', '/api/v1/job-feed/boards', { provider: 'lever', slug, company_name: 'X' })).status, 400, slug);
  }
  await assert.rejects(() => listBoard('evil', 'x'));
  for (const path of ['/mailbox', '/boards']) assert.equal((await sources(env, null, 'GET', `/api/v1/job-feed${path}`)).status, 401);
  assert.equal(await handleJobSources(new Request('http://localhost/api/v1/job-feed'), env, 'owner', new Headers()), null);
  assert.equal(await handleJobFeed(new Request('http://localhost/api/v1/other'), env, 'owner', new Headers()), null);
});
