// Pure Dashboard calculations, kept out of the component so they can be tested.

export const STATUS_META = {
  CONSIDERING: { label: 'Considering', tone: 'bg-slate-100 text-slate-700' },
  APPLIED: { label: 'Applied', tone: 'bg-blue-100 text-blue-800' },
  UNDER_REVIEW: { label: 'Under review', tone: 'bg-amber-100 text-amber-800' },
  INTERVIEWING: { label: 'Interviewing', tone: 'bg-indigo-50 text-indigo-800' },
  OFFER: { label: 'Offer', tone: 'bg-emerald-100 text-emerald-800' },
  REJECTED: { label: 'Not shortlisted', tone: 'bg-red-100 text-red-800' },
  INTERVIEWED_NOT_SELECTED: { label: 'Interviewed, not selected', tone: 'bg-orange-100 text-orange-800' },
  NO_RESPONSE: { label: 'No response', tone: 'bg-zinc-100 text-zinc-700' },
};

export const PIPELINE_STATUSES = ['CONSIDERING', 'APPLIED', 'UNDER_REVIEW', 'INTERVIEWING', 'OFFER'];
export const CLOSED_STATUSES = ['REJECTED', 'INTERVIEWED_NOT_SELECTED', 'NO_RESPONSE'];

export const FOLLOW_UP_AFTER_DAYS = 14;
export const CLOSING_SOON_DAYS = 14;
export const STRONG_MATCH_SCORE = 75;

const DAY_MS = 24 * 60 * 60 * 1000;

export function countByStatus(opportunities) {
  const counts = Object.fromEntries(Object.keys(STATUS_META).map((status) => [status, 0]));
  opportunities.forEach((item) => {
    if (item.status in counts) counts[item.status] += 1;
  });
  return counts;
}

// Inclusive YYYY-MM-DD bounds in UTC, matching the outreach summary API. null means all time.
export function getPeriodBounds(period, now = new Date()) {
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth();
  const day = now.getUTCDate();
  const date = (y, m, d) => new Date(Date.UTC(y, m, d)).toISOString().slice(0, 10);

  switch (period) {
    case 'all_time':
      return null;
    // Dates are stored without a time, so "last 24 hours" covers yesterday and today.
    case 'last_24h':
      return { start: date(year, month, day - 1), end: date(year, month, day) };
    case 'last_7':
      return { start: date(year, month, day - 6), end: date(year, month, day) };
    case 'yesterday':
      return { start: date(year, month, day - 1), end: date(year, month, day - 1) };
    case 'this_week': {
      const sinceMonday = (new Date(Date.UTC(year, month, day)).getUTCDay() + 6) % 7;
      return { start: date(year, month, day - sinceMonday), end: date(year, month, day) };
    }
    case 'last_month':
      return { start: date(year, month - 1, 1), end: date(year, month, 0) };
    case 'last_30':
      return { start: date(year, month, day - 29), end: date(year, month, day) };
    case 'last_90':
      return { start: date(year, month, day - 89), end: date(year, month, day) };
    default:
      return { start: date(year, month, 1), end: date(year, month + 1, 0) };
  }
}

export function countApplications(opportunities, period, now = new Date()) {
  const bounds = getPeriodBounds(period, now);
  return opportunities.filter((item) => {
    if (item.status === 'CONSIDERING') return false;
    if (!bounds) return true;
    const applied = item.date_applied?.split('T')[0];
    return Boolean(applied) && applied >= bounds.start && applied <= bounds.end;
  }).length;
}

// Interviews dated inside the period, including completed and upcoming ones but not cancelled ones.
export function countInterviews(opportunities, details, period, now = new Date()) {
  const bounds = getPeriodBounds(period, now);
  return opportunities
    .flatMap((item) => details.get(item.id)?.interviews || [])
    .filter((iv) => {
      if (iv.status === 'CANCELLED') return false;
      if (!bounds) return true;
      const day = iv.interview_date?.split('T')[0];
      return Boolean(day) && day >= bounds.start && day <= bounds.end;
    }).length;
}

export function getMatchScore(details, id) {
  const score = details.get(id)?.ats_analysis?.match_score;
  return typeof score === 'number' ? score : null;
}

export function averageMatch(opportunities, details) {
  const scores = opportunities.map((item) => getMatchScore(details, item.id)).filter((score) => score !== null);
  if (!scores.length) return null;
  return Math.round(scores.reduce((sum, score) => sum + score, 0) / scores.length);
}

// Soonest first. Cancelled and completed interviews are never upcoming.
export function upcomingInterviews(opportunities, details, now = new Date()) {
  return opportunities
    .flatMap((item) =>
      (details.get(item.id)?.interviews || []).map((interview) => ({
        ...interview,
        opportunityId: item.id,
        companyName: item.company_name || 'Unknown company',
        jobTitle: item.job_title || 'Untitled position',
      }))
    )
    .filter(
      (iv) =>
        iv.status !== 'CANCELLED' &&
        iv.status !== 'COMPLETED' &&
        iv.interview_date &&
        new Date(iv.interview_date) >= now
    )
    .sort((a, b) => new Date(a.interview_date) - new Date(b.interview_date));
}

// The application that has waited longest without an update, if any has waited long enough.
export function followUpCandidate(opportunities, now = new Date()) {
  const quiet = opportunities
    .filter((item) => item.status === 'APPLIED' || item.status === 'UNDER_REVIEW')
    .map((item) => ({ ...item, quietDays: Math.floor((now - new Date(item.updated_at)) / DAY_MS) }))
    .filter((item) => item.quietDays >= FOLLOW_UP_AFTER_DAYS)
    .sort((a, b) => b.quietDays - a.quietDays);
  return quiet[0] || null;
}

// The best-matching role that is still only being considered.
export function readyToApply(opportunities, details) {
  const strong = opportunities
    .filter((item) => item.status === 'CONSIDERING')
    .map((item) => ({ ...item, score: getMatchScore(details, item.id) }))
    .filter((item) => item.score !== null && item.score >= STRONG_MATCH_SCORE)
    .sort((a, b) => b.score - a.score);
  return strong[0] || null;
}

// Open roles: offers first, then booked interviews by date, then the most recently updated.
export function activeOpportunities(opportunities, interviews) {
  const nextInterview = new Map();
  interviews.forEach((iv) => {
    if (!nextInterview.has(iv.opportunityId)) nextInterview.set(iv.opportunityId, iv.interview_date);
  });
  const rank = (item) => (item.status === 'OFFER' ? 0 : item.nextInterview ? 1 : 2);

  return opportunities
    .filter((item) => PIPELINE_STATUSES.includes(item.status))
    .map((item) => ({ ...item, nextInterview: nextInterview.get(item.id) || null }))
    .sort((a, b) => {
      if (rank(a) !== rank(b)) return rank(a) - rank(b);
      if (rank(a) === 1) return new Date(a.nextInterview) - new Date(b.nextInterview);
      return new Date(b.updated_at) - new Date(a.updated_at);
    });
}

// Date-only values are calendar dates, so they must not shift with the viewer's time zone.
export function formatDay(value, options = { day: 'numeric', month: 'short' }) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(value);
  return date.toLocaleDateString('en-GB', dateOnly ? { ...options, timeZone: 'UTC' } : options);
}

const CHANNEL_NAMES = { LINKEDIN: 'LinkedIn', WHATSAPP: 'WhatsApp' };

// The API builds outreach titles from the raw channel code, e.g. "LINKEDIN interaction with ...".
export function activityTitle({ type, title = '' }) {
  if (type !== 'OUTREACH') return title;
  return title.replace(/^[A-Z_]+(?= interaction )/, (code) => {
    const words = code.toLowerCase().replaceAll('_', ' ');
    return CHANNEL_NAMES[code] || words[0].toUpperCase() + words.slice(1);
  });
}

// Email, LinkedIn and WhatsApp always show, even at zero; other channels only once used.
export function outreachChannels(breakdown = {}) {
  const main = ['EMAIL', 'LINKEDIN', 'WHATSAPP'];
  const labels = { EMAIL: 'Email', LINKEDIN: 'LinkedIn', WHATSAPP: 'WhatsApp', CALL: 'Calls', PHONE: 'Phone', REFERRAL: 'Referral', OTHER: 'Other' };
  const extra = Object.keys(breakdown).filter((channel) => !main.includes(channel) && breakdown[channel] > 0);
  return [...main, ...extra].map((channel) => ({ channel, label: labels[channel] || channel, count: breakdown[channel] || 0 }));
}

export function greeting(now = new Date()) {
  const hour = now.getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

// The warning for an application about to move to No Response, or null.
export function closingSoon(opportunity) {
  const days = opportunity?.no_response_in_days;
  if (typeof days !== 'number' || days > CLOSING_SOON_DAYS) return null;
  if (days === 0) return 'Moves to No Response today';
  return `Moves to No Response in ${days} ${days === 1 ? 'day' : 'days'}`;
}
