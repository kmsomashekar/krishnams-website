import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import RecentActivity from '../components/RecentActivity';
import AddToCalendar from '../components/AddToCalendar';
import {
  CLOSED_STATUSES,
  PIPELINE_STATUSES,
  STATUS_META,
  activeOpportunities,
  closingSoon,
  averageMatch,
  countApplications,
  countByStatus,
  countInterviews,
  followUpCandidate,
  formatDay,
  getMatchScore,
  greeting,
  outreachChannels,
  readyToApply,
  upcomingInterviews,
} from '../lib/dashboard';

const BASE_URL = '';
const PERIODS = [
  ['last_24h', 'Last 24 hours'],
  ['yesterday', 'Yesterday'],
  ['last_7', 'Last 7 days'],
  ['this_week', 'This week'],
  ['this_month', 'This month'],
  ['last_month', 'Last month'],
  ['last_30', 'Last 30 days'],
  ['last_90', 'Last 90 days'],
  ['all_time', 'All time'],
];
const ACTIVE_ROWS = 5;
const FOLLOW_UP_ROWS = 5;

const CARD = 'bg-white border border-slate-200 rounded-xl p-5';
const TEXT_LINK = 'text-sm font-semibold text-indigo-700 hover:text-indigo-900 hover:underline';
const ROW_COLUMNS = 'md:grid md:grid-cols-[minmax(0,2.4fr)_minmax(0,1.2fr)_minmax(0,0.6fr)_minmax(0,1.2fr)] md:gap-3 md:items-center';

// Fetch the main list of opportunities
async function fetchOpportunities() {
  const res = await fetch(`${BASE_URL}/api/v1/opportunities`);
  if (!res.ok) {
    throw new Error('Network response was not ok');
  }
  const body = await res.json();
  if (!body?.success) {
    throw new Error(body?.message || 'Failed to load opportunities');
  }
  return body?.data || { opportunities: [] };
}

// Fetch details for a specific opportunity
async function fetchOpportunityDetail(id) {
  const res = await fetch(`${BASE_URL}/api/v1/opportunities/${id}`);
  if (!res.ok) {
    throw new Error(`HTTP error status: ${res.status}`);
  }
  const body = await res.json();
  // Validate both HTTP status and API success flag
  if (!body?.success) {
    throw new Error(body?.message || `Failed to validate opportunity detail for ID: ${id}`);
  }
  return body?.data || null;
}

// Fetch outreach summary based on selected period
async function fetchOutreachSummary(period) {
  const res = await fetch(`${BASE_URL}/api/v1/outreach/summary?period=${encodeURIComponent(period)}`);
  if (!res.ok) {
    throw new Error('Failed to load outreach summary');
  }
  const body = await res.json();
  if (!body?.success) {
    throw new Error(body?.error?.message || 'Failed to load outreach summary');
  }
  return body?.data || { total_people_contacted: 0, breakdown: {}, period_label: 'This month' };
}

// Fetch recent dashboard activity
async function fetchDashboardActivity() {
  const res = await fetch(`${BASE_URL}/api/v1/dashboard/activity`, {
    credentials: 'include'
  });

  if (!res.ok) {
    throw new Error('Failed to fetch dashboard activity');
  }

  return res.json();
}

async function fetchData(url) {
  const res = await fetch(url);
  const body = await res.json().catch(() => null);
  if (!res.ok || !body?.success) {
    throw new Error(body?.error?.message || 'Failed to load');
  }
  return body.data;
}

export default function Dashboard() {
  const [period, setPeriod] = useState('last_30');

  const {
    data: opportunityData,
    isLoading: isListLoading,
    isError: isListError,
    error: listError,
  } = useQuery({ queryKey: ['opportunities'], queryFn: fetchOpportunities });

  const opportunities = Array.isArray(opportunityData?.opportunities) ? opportunityData.opportunities : [];

  const { data: outreach, isLoading: isOutreachLoading } = useQuery({
    queryKey: ['outreach-summary', period],
    queryFn: () => fetchOutreachSummary(period),
  });

  const { data: activityData, isLoading: isActivityLoading } = useQuery({
    queryKey: ['dashboard-activity'],
    queryFn: fetchDashboardActivity,
  });

  // Both are optional extras: if either fails, its card is simply left out.
  const { data: followUpData } = useQuery({
    queryKey: ['outreach-follow-ups'],
    queryFn: () => fetchData('/api/v1/outreach/follow-ups'),
  });

  const { data: jobFeedData } = useQuery({
    queryKey: ['job-feed-summary'],
    queryFn: () => fetchData('/api/v1/job-feed'),
  });

  const opportunityIds = opportunities.map((o) => o.id);

  // Match scores and interviews only come with each opportunity's detail.
  const { data: detailData = [], isLoading: isDetailsLoading } = useQuery({
    queryKey: ['opportunity-details', opportunityIds],
    queryFn: () =>
      Promise.all(
        opportunityIds.map(async (id) => {
          try {
            return await fetchOpportunityDetail(id);
          } catch (err) {
            // One failed detail must not take the whole dashboard down.
            console.error(`Failed to load detail for opportunity ${id}:`, err);
            return null;
          }
        })
      ),
    enabled: opportunityIds.length > 0,
  });

  if (isListLoading) {
    return (
      <div className="flex flex-col justify-center items-center min-h-[400px] space-y-3">
        <div className="w-10 h-10 border-4 border-slate-200 border-t-indigo-600 rounded-full animate-spin"></div>
        <p className="text-slate-500 text-sm font-medium">Loading dashboard...</p>
      </div>
    );
  }

  if (isListError) {
    return (
      <div className="bg-red-50 border border-red-200 text-red-800 p-6 rounded-lg shadow-sm">
        <h3 className="text-base font-semibold mb-1">Unable to load dashboard</h3>
        <p className="text-sm opacity-90">{listError?.message || 'An error occurred while loading your opportunities.'}</p>
      </div>
    );
  }

  const now = new Date();
  const details = new Map(detailData.filter((d) => d?.id).map((d) => [d.id, d]));
  const counts = countByStatus(opportunities);
  const closedTotal = CLOSED_STATUSES.reduce((sum, status) => sum + counts[status], 0);
  const interviews = upcomingInterviews(opportunities, details, now);
  const nextInterview = interviews[0];
  const followUp = followUpCandidate(opportunities, now);
  const toApply = readyToApply(opportunities, details);
  const active = activeOpportunities(opportunities, interviews);
  const average = averageMatch(opportunities, details);
  const hasOpportunities = opportunities.length > 0;

  const summary = isDetailsLoading
    ? 'Checking your interviews...'
    : interviews.length === 0
      ? 'No interviews booked yet.'
      : `You have ${interviews.length} ${interviews.length === 1 ? 'interview' : 'interviews'} coming up.`;

  const channels = outreachChannels(outreach?.breakdown);
  const dueFollowUps = followUpData?.follow_ups || [];
  const newJobs = jobFeedData?.summary?.new || 0;
  const savedJobs = jobFeedData?.summary?.saved || 0;

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-900 tracking-tight">{greeting(now)}</h2>
          <p className="text-slate-600 text-sm mt-1">
            {formatDay(now.toISOString(), { weekday: 'long', day: 'numeric', month: 'long' })}. {summary}
          </p>
        </div>
        <div className="flex flex-col sm:flex-row gap-2">
          <Link to="/jd-analyzer" className="hidden sm:inline-flex items-center justify-center min-h-[44px] px-4 rounded-lg border border-slate-300 bg-white text-sm font-semibold text-slate-900 hover:bg-slate-50">
            Analyze a job description
          </Link>
          <Link to="/opportunities?new=1" className="inline-flex items-center justify-center min-h-[44px] px-4 rounded-lg bg-indigo-700 text-sm font-semibold text-white hover:bg-indigo-800">
            + Add opportunity
          </Link>
        </div>
      </div>

      <section className={CARD} aria-labelledby="summary-title">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <h3 id="summary-title" className="text-base font-semibold text-slate-900">Your activity</h3>
          <div className="flex items-center gap-2">
            <label htmlFor="period-select" className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Period:
            </label>
            <select
              id="period-select"
              value={period}
              onChange={(e) => setPeriod(e.target.value)}
              className="min-h-[36px] px-2 text-sm font-medium bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
            >
              {PERIODS.map(([value, label]) => (
                <option key={value} value={value}>{label}</option>
              ))}
            </select>
          </div>
        </div>
        <div className="grid grid-cols-3 gap-2">
          <Stat value={countApplications(opportunities, period, now)} label="Applications sent" />
          <Stat value={isDetailsLoading ? '...' : countInterviews(opportunities, details, period, now)} label="Interviews" />
          <Stat value={isDetailsLoading ? '...' : average === null ? '—' : `${average}%`} label="Average ATS match" note="All roles, any period" />
        </div>
        <Link to="/outreach" className="block mt-2 rounded-lg bg-slate-50 px-4 py-3 hover:ring-2 hover:ring-indigo-300">
          <div className="text-xs font-semibold text-slate-600">Outreach summary</div>
          <div className="grid grid-cols-3 sm:flex sm:items-end gap-x-8 gap-y-2 mt-1">
            <div className="col-span-3">
              <OutreachFigure value={isOutreachLoading ? '...' : outreach?.total_people_contacted ?? '—'} label="People contacted" />
            </div>
            {channels.map(({ channel, label, count }) => (
              <OutreachFigure key={channel} value={isOutreachLoading ? '...' : outreach ? count : '—'} label={label} />
            ))}
          </div>
        </Link>
      </section>

      {(nextInterview || followUp || toApply) && (
        <div className="grid grid-cols-1 md:grid-cols-[repeat(auto-fit,minmax(230px,1fr))] gap-4">
          {nextInterview && (
            <AttentionCard
              accent="border-t-indigo-700"
              labelTone="text-indigo-700"
              label={`Next interview · ${formatDay(nextInterview.interview_date, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}`}
              opportunityId={nextInterview.opportunityId}
              company={nextInterview.companyName}
              role={nextInterview.jobTitle}
              note={[
                nextInterview.round_title || `Round ${nextInterview.round_number || 1}`,
                nextInterview.interviewer_names && `with ${nextInterview.interviewer_names}`,
              ].filter(Boolean).join(' ')}
              to={`/opportunities/${nextInterview.opportunityId}/star-interview`}
              action="Prepare with STAR practice →"
              extra={<AddToCalendar interview={nextInterview} company={nextInterview.companyName} jobTitle={nextInterview.jobTitle} className={TEXT_LINK} />}
            />
          )}
          {followUp && (
            <AttentionCard
              accent="border-t-amber-700"
              labelTone="text-amber-700"
              label={`Follow up · quiet for ${followUp.quietDays} days`}
              opportunityId={followUp.id}
              company={followUp.company_name}
              role={followUp.job_title}
              note={[
                followUp.date_applied && `Applied ${formatDay(followUp.date_applied)}`,
                `no update since ${formatDay(followUp.updated_at)}`,
              ].filter(Boolean).join(', ')}
              warning={closingSoon(followUp)}
              to="/outreach"
              action="Log outreach →"
            />
          )}
          {toApply && (
            <AttentionCard
              accent="border-t-emerald-700"
              labelTone="text-emerald-700"
              label={`Ready to apply · ${toApply.score}% match`}
              opportunityId={toApply.id}
              company={toApply.company_name}
              role={toApply.job_title}
              note="Still marked Considering"
              to={`/opportunities/${toApply.id}`}
              action="Tailor your resume →"
            />
          )}
        </div>
      )}

      {(dueFollowUps.length > 0 || newJobs > 0 || savedJobs > 0) && (
        <div className="grid grid-cols-1 md:grid-cols-[repeat(auto-fit,minmax(300px,1fr))] gap-4">
          {dueFollowUps.length > 0 && (
            <section className={CARD} aria-labelledby="follow-ups-title">
              <h3 id="follow-ups-title" className="text-base font-semibold text-slate-900 mb-2">
                Outreach follow-ups due ({dueFollowUps.length})
              </h3>
              <ul>
                {dueFollowUps.slice(0, FOLLOW_UP_ROWS).map((item) => (
                  <li key={item.contact_id} className="border-t border-slate-200">
                    <Link to={`/outreach?contact=${item.contact_id}`} className="flex items-baseline justify-between gap-3 py-2 text-sm hover:underline">
                      <span className="min-w-0 text-slate-900">
                        <span className="font-semibold">{item.person_name}</span>
                        {item.company && <span className="text-slate-500"> · {item.company}</span>}
                      </span>
                      <span className="shrink-0 text-amber-700">Due {formatDay(item.follow_up_date)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
              {dueFollowUps.length > FOLLOW_UP_ROWS && (
                <Link to="/outreach" className={TEXT_LINK}>{dueFollowUps.length - FOLLOW_UP_ROWS} more in Outreach →</Link>
              )}
            </section>
          )}
          {(newJobs > 0 || savedJobs > 0) && (
            <section className={CARD} aria-labelledby="job-matches-title">
              <h3 id="job-matches-title" className="text-base font-semibold text-slate-900 mb-2">Job Feed</h3>
              <div className="flex gap-8 mb-3">
                <OutreachFigure value={newJobs} label="New jobs" />
                <OutreachFigure value={savedJobs} label="Saved jobs" />
              </div>
              <Link to="/job-feed" className={TEXT_LINK}>Review in Job Feed →</Link>
            </section>
          )}
        </div>
      )}

      {!hasOpportunities ? (
        <div className={`${CARD} py-12 text-center`}>
          <h3 className="text-lg font-semibold text-slate-900">No opportunities yet</h3>
          <p className="text-slate-600 text-sm mt-2">Add an opportunity to start tracking your job search.</p>
        </div>
      ) : (
        <section className={CARD} aria-labelledby="pipeline-title">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <h3 id="pipeline-title" className="text-base font-semibold text-slate-900">Your pipeline</h3>
            <span className="text-sm text-slate-500">
              {opportunities.length} {opportunities.length === 1 ? 'opportunity' : 'opportunities'}, as of today
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-5 gap-2">
            {PIPELINE_STATUSES.map((status) => (
              <Link
                key={status}
                to={`/opportunities?status=${status}`}
                className={`flex items-center justify-between sm:block rounded-lg px-4 py-2.5 sm:py-3.5 hover:ring-2 hover:ring-indigo-300 ${status === 'INTERVIEWING' ? 'bg-indigo-50' : 'bg-slate-50'}`}
              >
                <span className="block order-2 sm:order-none text-lg sm:text-3xl font-bold text-slate-900">{counts[status]}</span>
                <span className="block text-sm text-slate-600">{STATUS_META[status].label}</span>
              </Link>
            ))}
          </div>
          <div className="flex flex-wrap gap-x-5 gap-y-1 mt-4 text-sm text-slate-500">
            <span>Closed ({closedTotal})</span>
            {CLOSED_STATUSES.map((status) => (
              <Link key={status} to={`/opportunities?status=${status}`} className="hover:underline">
                {STATUS_META[status].label} {counts[status]}
              </Link>
            ))}
          </div>
        </section>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4 items-start">
        {hasOpportunities && (
          <section className={`${CARD} xl:col-span-2`} aria-labelledby="active-title">
            <div className="flex items-center justify-between gap-3 mb-3">
              <h3 id="active-title" className="text-base font-semibold text-slate-900">Active opportunities</h3>
              <Link to="/opportunities" className={TEXT_LINK}>View all {opportunities.length} →</Link>
            </div>
            {active.length === 0 ? (
              <p className="text-sm text-slate-600">Every opportunity is closed.</p>
            ) : (
              <>
                <div className={`hidden ${ROW_COLUMNS} pb-2 text-xs text-slate-500`} aria-hidden="true">
                  <span>Company and role</span>
                  <span>Status</span>
                  <span>Match</span>
                  <span>Next / last</span>
                </div>
                <ul>
                  {active.slice(0, ACTIVE_ROWS).map((op) => {
                    const score = getMatchScore(details, op.id);
                    return (
                      <li key={op.id} className={`border-t border-slate-200 py-3 ${ROW_COLUMNS}`}>
                        <Link to={`/opportunities/${op.id}`} className="block min-w-0 group">
                          <span className="block text-sm font-semibold text-slate-900 group-hover:underline">{op.company_name}</span>
                          <span className="block text-sm text-slate-600">{op.job_title}</span>
                        </Link>
                        <div className="flex flex-wrap items-center gap-2.5 mt-2 md:contents">
                          <span>
                            <span className={`inline-block px-2.5 py-0.5 rounded-full text-xs font-semibold ${STATUS_META[op.status].tone}`}>
                              {STATUS_META[op.status].label}
                            </span>
                          </span>
                          <span className="text-xs md:text-sm md:font-semibold text-slate-700">
                            {isDetailsLoading ? '...' : score === null ? '—' : `${score}%`}
                            <span className="md:hidden"> match</span>
                          </span>
                          <span className="text-xs md:text-sm text-slate-600">
                            {op.nextInterview
                              ? `Interview ${formatDay(op.nextInterview, { weekday: 'short', day: 'numeric', month: 'short' })}`
                              : `Updated ${formatDay(op.updated_at)}`}
                            {closingSoon(op) && <span className="block text-xs font-semibold text-amber-700">{closingSoon(op)}</span>}
                          </span>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </>
            )}
          </section>
        )}

        <div className="min-w-0">
          <RecentActivity activities={activityData?.data?.activities || []} isLoading={isActivityLoading} />
        </div>
      </div>
    </div>
  );
}

function AttentionCard({ accent, labelTone, label, opportunityId, company, role, note, warning, to, action, extra }) {
  return (
    <section className={`${CARD} border-t-4 ${accent}`}>
      <div className={`text-xs font-semibold mb-2 ${labelTone}`}>{label}</div>
      <Link to={`/opportunities/${opportunityId}`} className="block text-lg font-semibold text-slate-900 hover:underline">
        {company}
      </Link>
      <p className="text-sm text-slate-600 mt-1">{role}</p>
      <p className="text-sm text-slate-600 mb-3">{note}</p>
      {warning && <p className="text-sm font-semibold text-amber-700 -mt-2 mb-3">{warning}</p>}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <Link to={to} className={TEXT_LINK}>{action}</Link>
        {extra}
      </div>
    </section>
  );
}

function Stat({ value, label, note }) {
  return (
    <div className="rounded-lg bg-slate-50 px-4 py-3">
      <div className="text-xs font-semibold text-slate-600">{label}</div>
      <div className="text-3xl font-bold text-slate-900 mt-1">{value}</div>
      {note && <div className="text-xs text-slate-500 mt-1">{note}</div>}
    </div>
  );
}

function OutreachFigure({ value, label }) {
  return (
    <div>
      <div className="text-2xl font-bold text-slate-900">{value}</div>
      <div className="text-xs text-slate-600">{label}</div>
    </div>
  );
}
