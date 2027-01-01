import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';

const PROVIDERS = { greenhouse: 'Greenhouse', lever: 'Lever', ashby: 'Ashby', smartrecruiters: 'SmartRecruiters' };

// Boards that answered with India leadership roles in IT or security when checked.
const SUGGESTED = [
  ['greenhouse', 'druva', 'Druva'],
  ['greenhouse', 'highradius', 'HighRadius'],
  ['greenhouse', 'mongodb', 'MongoDB'],
  ['lever', 'zeta', 'Zeta'],
  ['lever', 'saviynt', 'Saviynt'],
  ['smartrecruiters', 'Sutherland', 'Sutherland'],
  ['smartrecruiters', 'NielsenIQ', 'NielsenIQ']
];

const ALERT_SENDERS = 'from:(jobalerts-noreply@linkedin.com OR jobs-listings@linkedin.com OR donotreply@jobalert.indeed.com OR donotreply@match.indeed.com OR info@iimjobs.com OR info@hirist.com OR info@jobfeed.hirist.com OR naukrialerts@naukri.com OR googlealerts-noreply@google.com)';

const empty = { provider: 'greenhouse', slug: '', company_name: '' };
const input = 'rounded-lg border border-slate-300 px-3 py-2 text-sm';
const secondary = 'rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-700 disabled:opacity-50';

export default function JobSources({ api }) {
  const qc = useQueryClient();
  const [form, setForm] = useState(empty);
  const [checking, setChecking] = useState('');
  const [error, setError] = useState('');

  const mailboxQuery = useQuery({ queryKey: ['job-feed-mailbox'], queryFn: () => api('/api/v1/job-feed/mailbox') });
  const boardsQuery = useQuery({ queryKey: ['job-feed-boards'], queryFn: () => api('/api/v1/job-feed/boards') });
  const mailbox = mailboxQuery.data?.mailbox;
  const boards = boardsQuery.data?.boards || [];
  const reload = () => qc.invalidateQueries({ queryKey: ['job-feed-boards'] });

  const add = useMutation({
    mutationFn: (board) => api('/api/v1/job-feed/boards', { method: 'POST', body: JSON.stringify(board) }),
    onMutate: () => setError(''),
    onSuccess: () => { setForm(empty); reload(); },
    onError: (e) => setError(e.message)
  });
  const remove = useMutation({
    mutationFn: (id) => api('/api/v1/job-feed/boards/' + id, { method: 'DELETE' }),
    onSuccess: reload,
    onError: (e) => setError(e.message)
  });

  // One board at a time; a failed board does not stop the others.
  const check = async (list) => {
    setError('');
    const failed = [];
    for (const board of list) {
      setChecking(board.company_name);
      try { await api(`/api/v1/job-feed/boards/${board.id}/refresh`, { method: 'POST' }); }
      catch (e) { failed.push(`${board.company_name}: ${e.message}`); }
      await reload();
    }
    setChecking('');
    setError(failed.join(' '));
  };

  const followed = new Set(boards.map((b) => `${b.provider}/${b.slug}`));
  const suggestions = SUGGESTED.filter(([provider, slug]) => !followed.has(`${provider}/${slug}`));

  return (
    <div className="space-y-5 text-sm text-slate-700">
      <section className="space-y-2">
        <h4 className="font-bold text-slate-900">Job alert emails</h4>
        {mailboxQuery.isError ? <p role="alert" className="text-rose-700">{mailboxQuery.error.message}</p>
          : !mailbox ? <p>Loading...</p>
          : !mailbox.address ? <p>Email forwarding is not configured on this server.</p>
          : (
            <>
              <p>Forward your job alerts to this address. Keep it private.</p>
              <p className="select-all break-all rounded-lg bg-slate-100 px-3 py-2 font-mono">{mailbox.address}</p>
              <ol className="list-decimal space-y-1 pl-5">
                <li>In Gmail, open Settings, then Forwarding and POP/IMAP, and add this forwarding address.</li>
                <li>Gmail sends a confirmation. Reopen this window to see the code, and enter it in Gmail.</li>
                <li>Create a filter with the text below in the From field or search box, and choose Forward to this address.</li>
              </ol>
              <p className="select-all break-all rounded-lg bg-slate-100 px-3 py-2 font-mono text-xs">{ALERT_SENDERS}</p>
              <p>For alerts already in Gmail: search with the same text, select up to 10 emails, choose Forward as attachment from the three-dot menu, and send to the address above.</p>
              {mailbox.confirm_code && <p className="font-semibold">Gmail confirmation code: <span className="select-all">{mailbox.confirm_code}</span></p>}
              {mailbox.confirm_url && <p><a href={mailbox.confirm_url} target="_blank" rel="noreferrer" className="font-semibold text-indigo-700">Confirm forwarding in Google ↗</a></p>}
              <p className="text-slate-500">{mailbox.last_received_at ? `Last email ${new Date(mailbox.last_received_at).toLocaleString()}. ${mailbox.last_result}` : 'No email received yet.'}</p>
              <p className="text-xs text-slate-400">Only job details and a cleaned link are kept; the email is discarded.</p>
            </>
          )}
      </section>

      <section className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <h4 className="font-bold text-slate-900">Employer career pages</h4>
          {boards.length > 0 && <button disabled={Boolean(checking)} onClick={() => check(boards)} className="rounded-lg bg-indigo-600 px-3 py-1.5 font-semibold text-white disabled:opacity-50">Check all now</button>}
        </div>
        {checking && <p role="status">Checking {checking}...</p>}
        {error && <p role="alert" className="text-rose-700">{error}</p>}
        <ul className="divide-y divide-slate-100">
          {boards.map((board) => (
            <li key={board.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <div>
                <span className="font-medium">{board.company_name}</span> <span className="text-slate-400">{PROVIDERS[board.provider]}</span>
                <div className="text-xs text-slate-500">{board.last_result || 'Not checked yet'}</div>
              </div>
              <div className="flex gap-2">
                <button disabled={Boolean(checking)} onClick={() => check([board])} className={secondary}>Check</button>
                <button disabled={Boolean(checking)} onClick={() => remove.mutate(board.id)} className={secondary}>Remove</button>
              </div>
            </li>
          ))}
        </ul>
        {suggestions.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-slate-500">Suggested:</span>
            {suggestions.map(([provider, slug, company_name]) => (
              <button key={slug} disabled={add.isPending} onClick={() => add.mutate({ provider, slug, company_name })} className={secondary}>+ {company_name}</button>
            ))}
          </div>
        )}
        <form onSubmit={(e) => { e.preventDefault(); add.mutate(form); }} className="grid gap-2 sm:grid-cols-[1fr_auto_1fr_auto]">
          <input required aria-label="Company" placeholder="Company" value={form.company_name} onChange={(e) => setForm({ ...form, company_name: e.target.value })} className={input} />
          <select aria-label="Career page system" value={form.provider} onChange={(e) => setForm({ ...form, provider: e.target.value })} className={input}>
            {Object.entries(PROVIDERS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
          <input required aria-label="Board name" placeholder="Board name from the careers address" value={form.slug} onChange={(e) => setForm({ ...form, slug: e.target.value })} className={input} />
          <button disabled={add.isPending} className={secondary}>Add</button>
        </form>
      </section>
    </div>
  );
}
