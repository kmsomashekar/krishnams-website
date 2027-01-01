import React from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { post } from '../lib/api';
import CopyButton from './CopyButton';

function Draft({ title, text }) {
  if (!text) return null;
  return (
    <div>
      <div className="flex items-center justify-between gap-3">
        <h4 className="text-xs font-bold uppercase text-slate-700">{title}</h4>
        <CopyButton text={text} />
      </div>
      <p className="mt-1 whitespace-pre-wrap rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm text-slate-700">{text}</p>
    </div>
  );
}

export default function ApplyPack({ opportunityId }) {
  const pack = useMutation({ mutationFn: () => post('/api/v1/assist/apply-pack', { opportunity_id: opportunityId }) });
  const queryClient = useQueryClient();
  const save = useMutation({
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['cover-letters'] }),
    mutationFn: () => post('/api/v1/cover-letters', { company_id: pack.data.company_id, title: `${pack.data.job_title} Cover Letter`, content: pack.data.cover_letter, status: 'DRAFT' }),
  });
  const result = pack.data;

  return (
    <div className="bg-white border border-slate-200 rounded-xl shadow-sm p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-bold text-slate-900 uppercase tracking-wider">Apply pack</h3>
          <p className="text-xs text-slate-500 mt-1">Resume changes, cover letter and recruiter note, drafted together.</p>
        </div>
        <button type="button" disabled={pack.isPending} onClick={() => { save.reset(); pack.mutate(); }} className="px-3 py-1.5 text-xs font-semibold rounded-md bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-50">
          {pack.isPending ? 'Preparing...' : result ? 'Prepare again' : 'Prepare apply pack'}
        </button>
      </div>
      {pack.isError && <p role="alert" className="mt-3 text-sm text-rose-700">{pack.error.message}</p>}
      {result && (
        <div className="mt-4 space-y-4">
          <p className="text-xs text-slate-500">Drafted from {result.resume_label}. Check every claim before you send it. Your resume has not been changed.</p>
          {result.unverified_numbers.length > 0 && (
            <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">Check these numbers, which are not in your resume: {result.unverified_numbers.join(', ')}</p>
          )}
          <Draft title="Suggested summary" text={result.summary} />
          {[['Bring forward', result.emphasise], ['Not shown in your resume', result.gaps]].filter(([, items]) => items.length).map(([title, items]) => (
            <div key={title}>
              <h4 className="text-xs font-bold uppercase text-slate-700">{title}</h4>
              <ul className="mt-1 list-disc pl-5 text-sm text-slate-700">{items.map((item) => <li key={item}>{item}</li>)}</ul>
            </div>
          ))}
          <Draft title="Cover letter" text={result.cover_letter} />
          <button type="button" disabled={save.isPending || save.isSuccess} onClick={() => save.mutate()} className="text-xs font-semibold text-indigo-700 hover:underline disabled:opacity-50">
            {save.isSuccess ? 'Saved to Cover Letters' : 'Save to Cover Letters'}
          </button>
          {save.isError && <p role="alert" className="text-sm text-rose-700">{save.error.message}</p>}
          <Draft title="Recruiter note" text={result.recruiter_note} />
        </div>
      )}
    </div>
  );
}
