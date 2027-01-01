import React from 'react';
import { activityTitle, formatDay } from '../lib/dashboard';

const DOT = {
  APPLICATION: 'bg-emerald-600',
  OUTREACH: 'bg-blue-600',
  INTERVIEW: 'bg-purple-600',
};

const SHOWN = 5;

function RecentActivity({ activities = [], isLoading }) {
  return (
    <section className="bg-white border border-slate-200 rounded-xl p-5" aria-labelledby="activity-title">
      <h3 id="activity-title" className="text-base font-semibold text-slate-900 mb-3">
        Recent activity
      </h3>

      {isLoading ? (
        <p className="text-sm text-slate-500">Loading activity...</p>
      ) : activities.length === 0 ? (
        <p className="text-sm text-slate-500">No recent activity.</p>
      ) : (
        <ul>
          {activities.slice(0, SHOWN).map((activity, index) => (
            <li key={index} className="flex items-baseline gap-2.5 py-2 border-t border-slate-200 text-sm">
              <span className={`w-2 h-2 shrink-0 rounded-full ${DOT[activity.type] || 'bg-slate-400'}`} aria-hidden="true" />
              <span className="flex-1 min-w-0 text-slate-800">
                {activityTitle(activity)}
                {activity.company && <span className="text-slate-500"> · {activity.company}</span>}
              </span>
              <span className="text-slate-500 whitespace-nowrap">{formatDay(activity.date)}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export default RecentActivity;
