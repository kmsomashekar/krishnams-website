import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '../lib/api';

const COLUMNS = [['applications', 'Applied'], ['replies', 'Replies'], ['interviews', 'Interviews'], ['offers', 'Offers']];
const share = (part, whole) => (whole ? ` (${Math.round((part / whole) * 100)}%)` : '');

export default function Insights() {
  const { data, isLoading, isError, error } = useQuery({ queryKey: ['insights'], queryFn: () => api('/api/v1/assist/insights') });
  if (isLoading) return <p className="text-sm text-slate-500">Loading...</p>;
  if (isError) return <p role="alert" className="text-sm text-rose-700">{error.message}</p>;
  const { total, groups } = data;

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-2xl font-bold text-slate-900">What's Working</h2>
        <p className="mt-1 text-sm text-slate-600">All time, for roles past Considering. A reply is any response from the employer, including a rejection.</p>
      </div>
      {total.applications === 0 ? (
        <p className="rounded-xl border border-slate-200 bg-white p-8 text-center text-slate-600">No applications yet.</p>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {COLUMNS.map(([key, label]) => (
              <div key={key} className="rounded-xl border border-slate-200 bg-white p-4">
                <div className="text-xs font-semibold text-slate-600">{label}</div>
                <div className="mt-1 text-2xl font-bold text-slate-900">{total[key]}</div>
              </div>
            ))}
          </div>
          {total.applications < 10 && <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">With fewer than 10 applications, treat any difference below as chance.</p>}
          {groups.map((group) => (
            <section key={group.title} className="overflow-x-auto rounded-xl border border-slate-200 bg-white p-4">
              <h3 className="mb-2 text-base font-semibold text-slate-900">{group.title}</h3>
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="text-xs text-slate-500">
                    <th className="py-2 pr-2 font-medium" />
                    {COLUMNS.map(([key, label]) => <th key={key} className="px-1 py-2 text-right font-medium">{label}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {group.rows.map((row) => (
                    <tr key={row.name} className="border-t border-slate-200">
                      <th scope="row" className="py-2 pr-2 font-medium text-slate-800">{row.name}</th>
                      {COLUMNS.map(([key]) => (
                        <td key={key} className="px-1 py-2 text-right text-slate-700">
                          {row[key]}
                          {key !== 'applications' && <span className="hidden text-slate-500 sm:inline">{share(row[key], row.applications)}</span>}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          ))}
        </>
      )}
    </div>
  );
}
