import test from 'node:test';
import assert from 'node:assert/strict';
import {
  activeOpportunities,
  activityTitle,
  averageMatch,
  countApplications,
  countByStatus,
  countInterviews,
  followUpCandidate,
  getPeriodBounds,
  outreachChannels,
  readyToApply,
  upcomingInterviews,
} from '../frontend/src/lib/dashboard.js';

const now = new Date('2027-01-01T07:00:00Z');
const opp = (id, status, extra = {}) => ({ id, status, company_name: id, updated_at: '2026-12-30T00:00:00Z', ...extra });
const detail = (id, score, interviews = []) => [id, { ats_analysis: score == null ? null : { match_score: score }, interviews }];

test('status counts cover every opportunity', () => {
  const counts = countByStatus([opp('a', 'INTERVIEWING'), opp('b', 'NO_RESPONSE'), opp('c', 'INTERVIEWING')]);
  assert.equal(counts.INTERVIEWING, 2);
  assert.equal(counts.NO_RESPONSE, 1);
  assert.equal(Object.values(counts).reduce((a, b) => a + b, 0), 3);
});

test('period bounds cross month and year edges', () => {
  assert.deepEqual(getPeriodBounds('last_30', now), { start: '2026-12-03', end: '2027-01-01' });
  assert.deepEqual(getPeriodBounds('last_month', now), { start: '2026-12-01', end: '2026-12-31' });
  assert.deepEqual(getPeriodBounds('this_week', now), { start: '2026-12-28', end: '2027-01-01' });
  assert.deepEqual(getPeriodBounds('yesterday', now), { start: '2026-12-31', end: '2026-12-31' });
  assert.deepEqual(getPeriodBounds('last_24h', now), { start: '2026-12-31', end: '2027-01-01' });
  assert.deepEqual(getPeriodBounds('last_7', now), { start: '2026-12-26', end: '2027-01-01' });
  assert.equal(getPeriodBounds('all_time', now), null);
});

test('applications are counted by date applied, never for roles only being considered', () => {
  const list = [
    opp('a', 'APPLIED', { date_applied: '2026-12-03' }),
    opp('b', 'REJECTED', { date_applied: '2026-11-01' }),
    opp('c', 'CONSIDERING', { date_applied: '2026-12-20' }),
  ];
  assert.equal(countApplications(list, 'last_30', now), 1);
  assert.equal(countApplications(list, 'all_time', now), 2);
});

test('cancelled, completed and past interviews are not upcoming', () => {
  const iv = (status, interview_date) => ({ status, interview_date });
  const details = new Map([
    detail('a', null, [
      iv('CANCELLED', '2027-01-02T09:00:00Z'),
      iv('COMPLETED', '2027-01-03T09:00:00Z'),
      iv('SCHEDULED', '2026-12-01T09:00:00Z'),
      iv('SCHEDULED', '2027-01-08T09:00:00Z'),
      iv('SCHEDULED', '2027-01-05T09:00:00Z'),
    ]),
  ]);
  const dates = upcomingInterviews([opp('a', 'INTERVIEWING')], details, now).map((i) => i.interview_date);
  assert.deepEqual(dates, ['2027-01-05T09:00:00Z', '2027-01-08T09:00:00Z']);
});

test('follow-up picks the longest-quiet application after 14 days', () => {
  const list = [
    opp('recent', 'APPLIED', { updated_at: '2026-12-25T00:00:00Z' }),
    opp('quiet', 'APPLIED', { updated_at: '2026-12-18T00:00:00Z' }),
    opp('quieter', 'UNDER_REVIEW', { updated_at: '2026-12-01T00:00:00Z' }),
    opp('closed', 'REJECTED', { updated_at: '2026-10-01T00:00:00Z' }),
  ];
  assert.equal(followUpCandidate(list, now).id, 'quieter');
  assert.equal(followUpCandidate([list[0]], now), null);
});

test('ready to apply needs a considered role with a strong match', () => {
  const list = [opp('weak', 'CONSIDERING'), opp('strong', 'CONSIDERING'), opp('applied', 'APPLIED')];
  const details = new Map([detail('weak', 60), detail('strong', 88), detail('applied', 95)]);
  assert.equal(readyToApply(list, details).id, 'strong');
  assert.equal(readyToApply([list[0]], details), null);
  assert.equal(averageMatch(list, details), 81);
  assert.equal(averageMatch(list, new Map()), null);
});

test('active list drops closed roles and puts offers, then interviews, first', () => {
  const list = [
    opp('applied', 'APPLIED'),
    opp('rejected', 'REJECTED'),
    opp('later', 'INTERVIEWING'),
    opp('sooner', 'INTERVIEWING'),
    opp('offer', 'OFFER'),
  ];
  const interviews = [
    { opportunityId: 'sooner', interview_date: '2027-01-05T09:00:00Z' },
    { opportunityId: 'later', interview_date: '2027-01-08T09:00:00Z' },
  ];
  assert.deepEqual(activeOpportunities(list, interviews).map((o) => o.id), ['offer', 'sooner', 'later', 'applied']);
});

test('outreach titles show channel names, not codes', () => {
  assert.equal(activityTitle({ type: 'OUTREACH', title: 'LINKEDIN interaction with Priya' }), 'LinkedIn interaction with Priya');
  assert.equal(activityTitle({ type: 'OUTREACH', title: 'PHONE_CALL interaction with Priya' }), 'Phone call interaction with Priya');
  assert.equal(activityTitle({ type: 'APPLICATION', title: 'Applied for IT Lead' }), 'Applied for IT Lead');
});

test('interviews are counted by date in the period, without cancelled ones', () => {
  const iv = (status, interview_date) => ({ status, interview_date });
  const details = new Map([
    detail('a', null, [
      iv('COMPLETED', '2026-12-10T09:00:00Z'),
      iv('CANCELLED', '2026-12-11T09:00:00Z'),
      iv('SCHEDULED', '2027-01-05T09:00:00Z'),
    ]),
  ]);
  const list = [opp('a', 'INTERVIEWING')];
  assert.equal(countInterviews(list, details, 'last_month', now), 1);
  assert.equal(countInterviews(list, details, 'all_time', now), 2);
});

test('outreach always lists Email, LinkedIn and WhatsApp', () => {
  const shown = outreachChannels({ LINKEDIN: 3, CALL: 1, PHONE: 0 }).map((c) => `${c.label} ${c.count}`);
  assert.deepEqual(shown, ['Email 0', 'LinkedIn 3', 'WhatsApp 0', 'Calls 1']);
});
