// Job alert emails forwarded to a user's private address become Job Feed jobs.
// Only job details and a clean link are kept. The email itself is discarded,
// because alerts carry one-click links that sign the reader in.

import PostalMime from 'postal-mime';
import { addDiscoveredJobs } from './job-feed.js';

// Room for a batch of older alerts forwarded together as attachments.
const MAX_EMAIL_BYTES = 10_000_000;
const MAX_ATTACHED_ALERTS = 50;

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', middot: '·', ndash: '–', mdash: '—' };
const decodeEntities = (value) => value.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, code) => {
  if (code[0] !== '#') return ENTITIES[code.toLowerCase()] ?? whole;
  const number = code[1].toLowerCase() === 'x' ? parseInt(code.slice(2), 16) : Number(code.slice(1));
  return number > 0 && number <= 0x10ffff ? String.fromCodePoint(number) : whole;
});
const tidy = (value) => decodeEntities(value).replace(/[\u034f\u200b-\u200f\ufeff]/g, '').replace(/\s+/g, ' ').trim();

// ---------------------------------------------------------------------------
// HTML alerts
// ---------------------------------------------------------------------------

// Follows the sender's click trackers far enough to read the job page address,
// then drops the query string, which holds sign-in and tracking values.
export function jobLink(href) {
  try {
    let url = new URL(decodeEntities(href));
    if (url.hostname === 'cm.iimjobs.com') url = new URL(url.searchParams.get('redirect'));
    if (url.hostname === 'postoffice.hirist.com') url = new URL(decodeURIComponent(url.pathname.split('/')[2] ?? ''));
    const isJob = (/^www\.(iimjobs|hirist)\.com$/.test(url.hostname) && url.pathname.startsWith('/j/'))
      || (url.hostname === 'www.naukri.com' && url.pathname.startsWith('/jd/job-listings-'));
    return isJob ? `https://${url.hostname}${url.pathname}` : null;
  } catch (_) {
    return null;
  }
}

// The text that follows each job link, up to the next different job.
function linkedBlocks(html) {
  const blocks = [];
  let current = null;
  const body = html.replace(/<(style|script|head)\b[\s\S]*?<\/\1>|<!--[\s\S]*?-->/gi, ' ');
  for (const part of body.split(/(<[^>]*>)/)) {
    if (part.startsWith('<')) {
      const href = /^<a\b[^>]*?\shref\s*=\s*"([^"]*)"/i.exec(part)?.[1];
      const link = href && jobLink(href);
      if (link && link !== current?.link) {
        current = { link, texts: [] };
        blocks.push(current);
      }
    } else if (current) {
      const value = tidy(part);
      if (value && value !== '☆') current.texts.push(value);
    }
  }
  return blocks;
}

// iimjobs and hirist job cards: a title, then "Company · years · location".
function parseCards(html) {
  return linkedBlocks(html).flatMap(({ link, texts }) => {
    const title = texts[0]?.replace(/\s*☆$/, '');
    const detail = texts.slice(1, 4).find((t) => t.includes('·'));
    if (!title || !detail) return [];
    const parts = detail.split('·').map((p) => p.trim());
    return [{ title, company_name: parts[0], location: parts.length > 2 ? parts.at(-1) : '', source_url: link }];
  });
}

// hirist "interesting opportunities" list: "Company - Title (years)", then "- City".
function parseHiristList(html) {
  return linkedBlocks(html).flatMap(({ link, texts }) => {
    const match = /^(?:\[[^\]]*\]:?\s*)?(.+?)\s+-\s+(.+?)(?:\s*\([\d\s+–-]*yrs?\))?$/i.exec(texts[0] ?? '');
    if (!match) return [];
    const place = texts.slice(1, 3).map((t) => t.replace(/^-\s*/, '')).find(Boolean);
    return [{ company_name: match[1], title: match[2], location: place ?? '', source_url: link }];
  });
}

// Naukri: title link, company, optional rating, location.
function parseNaukri(html) {
  return linkedBlocks(html).flatMap(({ link, texts }) => {
    const [title, company, ...rest] = texts;
    const location = rest.find((t) => !/^\d(\.\d)?$/.test(t));
    if (!title || !company) return [];
    return [{ title, company_name: company, location: location ?? '', source_url: link }];
  });
}

// ---------------------------------------------------------------------------
// Plain text alerts
// ---------------------------------------------------------------------------

const lines = (value) => value.split('\n').map(tidy).filter(Boolean);

function parseLinkedIn(text) {
  return text.split(/^-{5,}\s*$/m).flatMap((block) => {
    const id = /View job:\s*https:\/\/www\.linkedin\.com\/(?:comm\/)?jobs\/view\/(\d+)/.exec(block);
    if (!id) return [];
    const [title, company, location] = lines(block.slice(0, id.index))
      .filter((line) => !/^hi\b.*,$|based on your|is hiring for/i.test(line));
    if (!title || !company) return [];
    return [{ title, company_name: company, location: location ?? '', source_url: `https://www.linkedin.com/jobs/view/${id[1]}/` }];
  });
}

// Indeed digest: paragraphs of "title / Company - Location / ... / link".
function parseIndeedAlert(text) {
  return text.split(/\n\s*\n/).flatMap((block) => {
    const rows = lines(block);
    const link = rows.findIndex((row) => /^https:\/\/[a-z]+\.indeed\.com\/(rc|pagead)\//.test(row));
    if (link < 2) return [];
    const place = /^(.+) - (.+)$/.exec(rows[1]);
    if (!place) return [];
    const url = new URL(rows[link]);
    const key = url.searchParams.get('jk');
    return [{
      title: rows[0],
      company_name: place[1],
      location: place[2],
      salary_text: rows.find((row, i) => i > 1 && i < link && /^[₹$€£]/.test(row)) ?? null,
      source_url: key ? `https://${url.hostname}/viewjob?jk=${encodeURIComponent(key)}` : null
    }];
  });
}

// Indeed single match. Its link is a personal tracker, so a search is stored.
function parseIndeedMatch(text) {
  const rows = lines(text);
  const start = rows.findIndex((row) => /could be a match|take a look/i.test(row));
  if (start < 0) return [];
  const [title, company, location] = rows.slice(start + 1);
  if (!title || !company || !location) return [];
  const search = new URLSearchParams({ q: `${title} ${company}`, l: location.split(',')[0] });
  return [{ title, company_name: company, location, source_url: `https://in.indeed.com/jobs?${search}` }];
}

// ---------------------------------------------------------------------------
// Google Alerts
// ---------------------------------------------------------------------------

// Results are web pages, often hiring posts, not job cards. Only LinkedIn posts
// and job pages, or results that name a leadership role, are kept.
const ROLE = /\b(?:(?:head|director|vp|vice president|general manager)(?:\s+of\s+|\s*[-–,]\s*|\s+)(?:global |enterprise )?(?:information technology|information security|cyber ?security|it(?: infrastructure| security| operations)?|infrastructure|security|grc|risk|technology)(?: (?:and|&) (?:it|security|infrastructure|operations))?|(?:(?:virtual|fractional|interim) )?ciso|chief information(?: security)? officer|(?:it|cyber ?security|security|infrastructure) (?:director|head))\b/i;
const CITY = /\b(bengaluru|bangalore|chennai|hyderabad|pune|mumbai|gurugram|gurgaon|noida|delhi)\b/i;

// Google wraps each result; the page address is in the "url" parameter.
export function alertTarget(href) {
  try {
    const wrapper = new URL(decodeEntities(href));
    if (wrapper.hostname !== 'www.google.com' || wrapper.pathname !== '/url') return null;
    const url = new URL(wrapper.searchParams.get('url'));
    if (!['http:', 'https:'].includes(url.protocol)) return null;
    if (/(^|\.)linkedin\.com$/.test(url.hostname)) return `https://${url.hostname}${url.pathname}`;
    return url.href;
  } catch (_) {
    return null;
  }
}

// Who posted it: "Name on LinkedIn: ...", "Name's Post", or the address.
function postedBy(headline, url) {
  const named = /^(.{2,80}?)(?: on LinkedIn\b|['’]s Post\b)/i.exec(headline)?.[1];
  const { hostname, pathname } = new URL(url);
  const handle = /^\/posts\/([^_/]+)_/.exec(pathname)?.[1];
  if (named ?? handle) return `Post by ${named ?? handle}`;
  return hostname.replace(/^www\./, '');
}

function parseGoogleAlert(html) {
  const text = (value) => tidy(value.replace(/<[^>]*>/g, ' '));
  const results = [...html.matchAll(/<a\b[^>]*?\shref="([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi)]
    .map((m) => ({ url: alertTarget(m[1]), headline: text(m[2]), start: m.index, end: m.index + m[0].length }))
    .filter((r) => r.url && r.headline);
  return results.flatMap((result, i) => {
    // Text up to the next result, without share and feedback links.
    const snippet = text(html.slice(result.end, results[i + 1]?.start ?? result.end + 1500).replace(/<a\b[\s\S]*?<\/a>/gi, ' '));
    const both = `${result.headline} . ${snippet}`;
    const role = ROLE.exec(both)?.[0];
    const linkedin = /linkedin\.com\/(posts|jobs|feed\/update)\//.test(result.url);
    if (!role && !linkedin) return [];
    return [{
      title: role ?? result.headline,
      company_name: postedBy(result.headline, result.url),
      location: CITY.exec(both)?.[0] ?? '',
      source_url: result.url,
      // A poster is not an employer, so these are matched by link alone.
      linkOnly: true
    }];
  });
}

const SENDERS = [
  ['jobalerts-noreply@linkedin.com', 'LINKEDIN', (mail) => parseLinkedIn(mail.text)],
  ['jobs-listings@linkedin.com', 'LINKEDIN', (mail) => parseLinkedIn(mail.text)],
  ['donotreply@jobalert.indeed.com', 'INDEED', (mail) => parseIndeedAlert(mail.text)],
  ['donotreply@match.indeed.com', 'INDEED', (mail) => parseIndeedMatch(mail.text)],
  ['info@iimjobs.com', 'IIMJOBS', (mail) => parseCards(mail.html)],
  ['info@jobfeed.hirist.com', 'HIRIST', (mail) => parseCards(mail.html)],
  ['info@hirist.com', 'HIRIST', (mail) => parseHiristList(mail.html)],
  ['naukrialerts@naukri.com', 'NAUKRI', (mail) => parseNaukri(mail.html)],
  ['googlealerts-noreply@google.com', 'GOOGLE_ALERTS', (mail) => parseGoogleAlert(mail.html)]
];

export function parseJobAlert({ from, text, html }) {
  const sender = SENDERS.find(([address]) => address === String(from ?? '').toLowerCase());
  if (!sender) return null;
  const mail = { text: String(text ?? '').replace(/\r\n?/g, '\n'), html: String(html ?? '') };
  return { source: sender[1], jobs: sender[2](mail).slice(0, 100) };
}

// Gmail asks the forwarding address to confirm before it will forward.
function confirmation(mail) {
  if (String(mail.from?.address).toLowerCase() !== 'forwarding-noreply@google.com') return null;
  const body = `${mail.subject}\n${mail.text ?? ''}`;
  return {
    code: /confirmation code:\s*(\d{6,12})/i.exec(body)?.[1] ?? /\(#(\d{6,12})\)/.exec(body)?.[1] ?? null,
    url: /https:\/\/mail(?:-settings)?\.google\.com\/mail\/vf-[^\s<>"]+/.exec(body)?.[0] ?? null
  };
}

export async function receiveJobAlert(message, env) {
  const token = /^(jobs-[0-9a-f]{24})@/i.exec(message.to ?? '')?.[1]?.toLowerCase();
  const box = token && await env.DB.prepare('SELECT * FROM job_feed_mailboxes WHERE token = ?').bind(token).first();
  if (!box) return message.setReject('Unknown address.');
  if (message.rawSize > MAX_EMAIL_BYTES) return message.setReject('Message too large.');

  // Attached emails stay separate, so each keeps its own sender and body.
  const mail = await PostalMime.parse(message.raw, { forceRfc822Attachments: true });
  const now = new Date().toISOString();
  const record = (result) => env.DB.prepare('UPDATE job_feed_mailboxes SET last_received_at=?,last_result=? WHERE token=?').bind(now, result, token).run();

  const confirm = confirmation(mail);
  if (confirm) {
    await env.DB.prepare('UPDATE job_feed_mailboxes SET confirm_code=?,confirm_url=?,last_received_at=?,last_result=? WHERE token=?')
      .bind(confirm.code, confirm.url, now, 'Gmail confirmation received.', token).run();
    return;
  }

  // Gmail's "Forward as attachment" is how alerts already in the inbox get in.
  const attached = (mail.attachments ?? []).filter((part) => part.mimeType === 'message/rfc822').slice(0, MAX_ATTACHED_ALERTS);
  const mails = attached.length
    ? await Promise.all(attached.map((part) => PostalMime.parse(part.content)))
    : [mail];

  // Jobs are collected per site first, which keeps database requests few.
  const bySource = new Map();
  let unsupported = 0;
  for (const each of mails) {
    const alert = parseJobAlert({ from: each.from?.address, text: each.text, html: each.html });
    if (!alert) unsupported += 1;
    else bySource.set(alert.source, [...(bySource.get(alert.source) ?? []), ...alert.jobs]);
  }

  if (!bySource.size) return record('Ignored an email that is not from a supported job site.');
  const results = [];
  for (const [source, jobs] of bySource) {
    if (!jobs.length) { results.push(`Could not read any jobs from a ${source} alert.`); continue; }
    const tally = await addDiscoveredJobs(env, box.user_id, source, jobs);
    results.push(`${source}: ${tally.added} new, ${tally.duplicates} already known, ${tally.set_aside} set aside as weak.`);
  }
  if (unsupported) results.push(`${unsupported} attached email(s) were not from a supported job site.`);
  return record(results.join(' '));
}
