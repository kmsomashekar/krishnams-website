import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import JobSources from './JobSources';
import PastePost from '../components/PastePost';
import ReferralContacts from '../components/ReferralContacts';
import { clearSharedPost, sharedPost } from '../lib/share';

async function api(path, options = {}) {
  const response = await fetch(path, { headers: { 'Content-Type': 'application/json' }, ...options });
  const body = await response.json().catch(() => null);
  if (!response.ok || !body?.success) throw new Error(body?.error?.message || 'Request failed');
  return body.data;
}

const emptyJob = { title: '', company_name: '', location: '', employment_type: 'Full-time', source_url: '', posted_date: '', applicant_count: '', salary_text: '', description: '' };

const STATUS_LABELS = { NEW: 'New', SAVED: 'Saved', REVIEWED: 'Reviewed', SKIPPED: 'Skipped', ADDED_TO_OPPORTUNITIES: 'Added to Opportunities' };
const RECOMMENDATIONS = {
  APPLY: ['Apply', 'bg-emerald-100 text-emerald-800'],
  REVIEW: ['Review', 'bg-amber-100 text-amber-800'],
  SKIP: ['Skip', 'bg-slate-100 text-slate-700']
};
const SCREENS = {
  STRONG: ['Title match', 'bg-indigo-100 text-indigo-800'],
  POSSIBLE: ['Possible title match', 'bg-sky-50 text-sky-800'],
  WEAK: ['Weak title match', 'bg-slate-100 text-slate-600']
};
const SOURCES = { MANUAL: 'Imported by you', LINKEDIN: 'LinkedIn alert', INDEED: 'Indeed alert', IIMJOBS: 'iimjobs alert', HIRIST: 'hirist alert', NAUKRI: 'Naukri alert', GOOGLE_ALERTS: 'Google Alert', GREENHOUSE: 'Career page', LEVER: 'Career page', ASHBY: 'Career page', SMARTRECRUITERS: 'Career page' };
const DIMENSIONS = { title: 'Role and title', leadership: 'Leadership and experience', technical: 'Technical skills', security: 'Cybersecurity and GRC', industry: 'Industry', location: 'Location', employment: 'Employment type' };

// List fields are edited as free text and split only when saved, so spaces and
// new lines can be typed normally.
const LIST_FIELDS = [['titles', 'Target Titles'], ['locations', 'Preferred Locations'], ['employment_types', 'Employment Types'], ['keywords', 'Matching Keywords']];
const CANDIDATE_FIELDS = [['skills', 'Your Skills'], ['certifications', 'Your Certifications and Degrees'], ['industries', 'Industries (leave empty if any industry is fine)']];
const toText = (items) => (items || []).join('\n');
const toList = (value) => value.split('\n').map((item) => item.trim()).filter(Boolean);

const toForm = (profile) => ({
  name: profile.name,
  ...Object.fromEntries(LIST_FIELDS.map(([key]) => [key, toText(profile[key])])),
  ...Object.fromEntries(CANDIDATE_FIELDS.map(([key]) => [key, toText(profile.candidate?.[key])])),
  years_experience: String(profile.candidate?.years_experience ?? ''),
  min_match_score: String(profile.min_match_score ?? ''),
  max_applicants: String(profile.max_applicants ?? ''),
  immediate_joiner_priority: profile.immediate_joiner_priority
});

const toPayload = (form) => ({
  name: form.name,
  ...Object.fromEntries(LIST_FIELDS.map(([key]) => [key, toList(form[key])])),
  candidate: { ...Object.fromEntries(CANDIDATE_FIELDS.map(([key]) => [key, toList(form[key])])), years_experience: form.years_experience },
  min_match_score: form.min_match_score,
  max_applicants: form.max_applicants,
  immediate_joiner_priority: form.immediate_joiner_priority
});

function MatchDetails({ match }) {
  const groups = [
    ['Strong matching areas', match.strengths, 'text-emerald-700'],
    ['Missing mandatory requirements', match.essential_gaps, 'text-rose-700'],
    ['Other missing requirements', match.missing, 'text-amber-700'],
    ['Weak alignment', match.weak, 'text-slate-600'],
    ['Potential concerns', match.concerns, 'text-rose-700']
  ];
  return (
    <div className="mt-3 space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
      <div className="grid gap-x-6 gap-y-1 sm:grid-cols-2">
        {Object.entries(match.dimensions || {}).map(([key, value]) => (
          <div key={key} className="flex justify-between text-xs text-slate-600"><span>{DIMENSIONS[key] || key}</span><span className="font-semibold">{value.score} / {value.max}</span></div>
        ))}
      </div>
      {groups.filter(([, items]) => items?.length).map(([heading, items, colour]) => (
        <div key={heading}>
          <h4 className={'text-xs font-bold uppercase ' + colour}>{heading}</h4>
          <ul className="mt-1 list-disc pl-5 text-sm text-slate-700">{items.map((item) => <li key={item}>{item}</li>)}</ul>
        </div>
      ))}
      <p className="text-xs text-slate-400">Rule-based estimate from your search profile. Use JD Analyzer for a detailed assessment against a resume.</p>
    </div>
  );
}

// For a job known only by title and location: paste the description to score it.
function AddDescription({ job, busy, onDescribe }) {
  const [value, setValue] = useState('');
  return (
    <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
      <ul className="list-disc pl-5 text-sm text-slate-700">{(job.match_details?.reasons || []).map((reason) => <li key={reason}>{reason}</li>)}</ul>
      {!job.opportunity_id && (
        <form onSubmit={(e) => { e.preventDefault(); onDescribe(job.id, value); }}>
          <label className="mt-2 block text-sm font-medium text-slate-700">Job description<textarea required rows={5} value={value} onChange={(e) => setValue(e.target.value)} placeholder="Open the posting, copy its description and paste it here." className="mt-1 w-full rounded-lg border border-slate-300 p-2 text-sm" /></label>
          <button disabled={busy} className="mt-2 rounded-lg bg-indigo-600 px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-50">Score this job</button>
        </form>
      )}
    </div>
  );
}

function JobCard({ job, busy, onStatus, onTransfer, onOpen, onDescribe, onDelete }) {
  const [expanded, setExpanded] = useState(false);
  const match = job.match_details || {};
  const unscored = job.match_score === null;
  const [label, colour] = (unscored ? SCREENS[match.screen] : RECOMMENDATIONS[match.recommendation]) || RECOMMENDATIONS.SKIP;
  const button = 'rounded-lg border px-3 py-1.5 text-sm font-medium disabled:opacity-50';
  return (
    <article className="rounded-xl border border-slate-200 bg-white p-4 md:p-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <h3 className="text-lg font-semibold text-slate-900">{job.title}</h3>
          <p className="mt-1 text-sm font-medium text-slate-700">{job.company_name}</p>
          <p className="mt-1 text-sm text-slate-500">{[job.location, job.employment_type, job.posted_date, job.salary_text, SOURCES[job.source]].filter(Boolean).join(' · ')}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {!(unscored && job.opportunity_id) && <span className={'rounded-full px-3 py-1 text-sm font-bold ' + colour}>{unscored ? `${label} · add description to score` : `${job.match_score}% · ${label}`}</span>}
          <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs text-slate-600">{STATUS_LABELS[job.status] || job.status}</span>
        </div>
      </div>
      {match.essential_gaps?.length > 0 && <p className="mt-3 text-sm text-rose-700">Missing mandatory: {match.essential_gaps.join('; ')}</p>}
      {match.deprioritised && <p className="mt-2 text-sm text-amber-700">Listed lower: too many applicants.</p>}
      <p className="mt-3 line-clamp-3 whitespace-pre-line text-sm text-slate-600">{job.description}</p>
      <button type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)} className="mt-2 text-sm font-semibold text-indigo-700">{expanded ? 'Hide details' : unscored ? 'Add description to score' : 'Why this score?'}</button>
      {expanded && (unscored ? <AddDescription job={job} busy={busy} onDescribe={onDescribe} /> : <MatchDetails match={match} />)}
      <ReferralContacts contacts={job.contacts} jobTitle={job.title} companyName={job.company_name} />
      <div className="mt-4 flex flex-wrap gap-2">
        {job.source_url && <a href={job.source_url} target="_blank" rel="noreferrer" className={button + ' border-slate-300 text-slate-700'}>View Original ↗</a>}
        {job.opportunity_id ? (
          <button onClick={() => onOpen(job.opportunity_id)} className={button + ' border-slate-900 bg-slate-900 text-white'}>Open Opportunity</button>
        ) : (
          <>
            {job.status !== 'SAVED' && <button disabled={busy} onClick={() => onStatus(job.id, 'SAVED')} className={button + ' border-indigo-200 text-indigo-700'}>Save</button>}
            {job.status !== 'REVIEWED' && <button disabled={busy} onClick={() => onStatus(job.id, 'REVIEWED')} className={button + ' border-slate-300 text-slate-700'}>Mark Reviewed</button>}
            {job.status !== 'SKIPPED' && <button disabled={busy} onClick={() => onStatus(job.id, 'SKIPPED')} className={button + ' border-slate-300 text-slate-500'}>Skip</button>}
            <button disabled={busy} onClick={() => onTransfer(job.id)} className={button + ' border-slate-900 bg-slate-900 text-white'}>Add to Opportunities</button>
          </>
        )}
        <button disabled={busy} onClick={() => onDelete(job)} className={button + ' border-rose-200 text-rose-700'}>Delete</button>
      </div>
    </article>
  );
}

export default function JobFeed() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('ALL');
  const [minimum, setMinimum] = useState(0);
  const [importOpen, setImportOpen] = useState(false);
  // Opens by itself when a post was shared into the app.
  const [pasteOpen, setPasteOpen] = useState(() => Boolean(sharedPost()));
  // The person who posted, offered as a new Outreach contact.
  const [contact, setContact] = useState(null);
  const [jobForm, setJobForm] = useState(emptyJob);
  const [profileForm, setProfileForm] = useState(null);
  const [sourcesOpen, setSourcesOpen] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const profileQuery = useQuery({ queryKey: ['job-feed-profile'], queryFn: () => api('/api/v1/job-feed/profiles') });
  const jobsQuery = useQuery({
    queryKey: ['job-feed-jobs', status, search, minimum],
    queryFn: () => api('/api/v1/job-feed?' + new URLSearchParams({ status, q: search, min_score: minimum })),
    placeholderData: (previous) => previous
  });
  const profile = profileQuery.data?.profile;
  const jobs = jobsQuery.data?.jobs || [];
  const summary = jobsQuery.data?.summary || { total: 0, new: 0, saved: 0, strong: 0, threshold: 80 };

  const clearMessages = () => { setError(''); setSuccess(''); };
  const refresh = () => qc.invalidateQueries({ queryKey: ['job-feed-jobs'] });

  const importMutation = useMutation({
    mutationFn: async ({ job, person }) => {
      const data = await api('/api/v1/job-feed', { method: 'POST', body: JSON.stringify(job) });
      if (!person?.add) return data;
      const { add, ...details } = person;
      try {
        await api('/api/v1/contacts', { method: 'POST', body: JSON.stringify(details) });
        return { ...data, contactAdded: person.person_name };
      } catch (e) {
        return { ...data, contactError: e.message };
      }
    },
    onSuccess: (data) => {
      refresh(); setImportOpen(false); setJobForm(emptyJob); setContact(null);
      setError(data.contactError ? `The job was added, but the contact was not: ${data.contactError}` : '');
      setSuccess(`Job added to your feed with a ${data.match_score}% match.${data.contactAdded ? ` ${data.contactAdded} was added to Outreach.` : ''}`);
      if (data.contactAdded) qc.invalidateQueries({ queryKey: ['contacts'] });
    }
  });
  const statusMutation = useMutation({
    mutationFn: ({ id, status: next }) => api('/api/v1/job-feed/' + id, { method: 'PATCH', body: JSON.stringify({ status: next }) }),
    onMutate: clearMessages,
    onSuccess: refresh,
    onError: (e) => setError(e.message)
  });
  const describeMutation = useMutation({
    mutationFn: ({ id, description }) => api('/api/v1/job-feed/' + id, { method: 'PATCH', body: JSON.stringify({ description }) }),
    onMutate: clearMessages,
    onSuccess: (data) => { refresh(); setSuccess(`Scored: ${data.match_score}% match.`); },
    onError: (e) => setError(e.message)
  });
  const deleteMutation = useMutation({
    mutationFn: (id) => api('/api/v1/job-feed/' + id, { method: 'DELETE' }),
    onMutate: clearMessages,
    onSuccess: refresh,
    onError: (e) => setError(e.message)
  });
  const transferMutation = useMutation({
    mutationFn: (id) => api('/api/v1/job-feed/' + id + '/add-to-opportunity', { method: 'POST' }),
    onMutate: clearMessages,
    onSuccess: (data) => {
      refresh();
      qc.invalidateQueries({ queryKey: ['opportunities'] });
      navigate('/opportunities/' + data.opportunity_id);
    },
    onError: (e) => setError(e.message)
  });
  const profileMutation = useMutation({
    mutationFn: (payload) => api('/api/v1/job-feed/profiles', { method: 'PUT', body: JSON.stringify(payload) }),
    onSuccess: (data) => {
      qc.invalidateQueries({ queryKey: ['job-feed-profile'] });
      refresh();
      setProfileForm(null);
      setError('');
      setSuccess(data.rescored ? `Search profile saved and ${data.rescored} job(s) re-scored.` : 'Search profile saved.');
    }
  });

  const openImport = () => { clearMessages(); importMutation.reset(); setContact(null); setImportOpen(true); };
  const closePaste = () => { clearSharedPost(); setPasteOpen(false); };
  const fillFromPost = (found, postText) => {
    closePaste();
    openImport();
    setJobForm({
      ...emptyJob,
      title: found.title, company_name: found.company_name, location: found.location,
      employment_type: found.employment_type || emptyJob.employment_type,
      source_url: postText.match(/https?:\/\/[^\s<>"]+/)?.[0] || '',
      description: postText
    });
    if (found.contact_name) setContact({ add: true, person_name: found.contact_name, company: found.contact_company, email: found.contact_email || null });
  };
  const openProfile = () => { clearMessages(); profileMutation.reset(); setProfileForm(toForm(profile)); };
  const setJob = (key) => (value) => setJobForm({ ...jobForm, [key]: value });
  const setField = (key) => (value) => setProfileForm({ ...profileForm, [key]: value });

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-2xl font-bold text-slate-900">Job Feed</h2>
          <p className="mt-1 text-sm text-slate-500">Jobs from your alerts, career pages and imports, ranked against your search profile.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button onClick={() => { clearMessages(); setSourcesOpen(true); }} className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50">Job Sources</button>
          <button disabled={!profile} onClick={openProfile} className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50">Search Profile</button>
          <button onClick={() => { clearMessages(); setPasteOpen(true); }} className="rounded-lg border border-indigo-300 bg-indigo-50 px-4 py-2 text-sm font-semibold text-indigo-700 hover:bg-indigo-100">Paste a post</button>
          <button onClick={openImport} className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700">+ Import Job</button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[['Jobs in Feed', summary.total], ['New', summary.new], ['Saved', summary.saved], [`${summary.threshold}%+ Matches`, summary.strong]].map(([label, value]) => (
          <div key={label} className="rounded-xl border border-slate-200 bg-white p-4"><div className="text-xs font-medium text-slate-500">{label}</div><div className="mt-1 text-2xl font-bold text-slate-900">{value}</div></div>
        ))}
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-4">
        <div className="grid gap-3 md:grid-cols-[1fr_auto_auto]">
          <input aria-label="Search jobs" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search title, company or location..." className="rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none" />
          <select aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value)} className="rounded-lg border border-slate-300 px-3 py-2 text-sm">
            <option value="ALL">All except skipped</option>
            {Object.entries(STATUS_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
          <select aria-label="Minimum match" value={minimum} onChange={(e) => setMinimum(Number(e.target.value))} className="rounded-lg border border-slate-300 px-3 py-2 text-sm">
            <option value={0}>Any match</option>
            {[60, 70, 80, 90].map((value) => <option key={value} value={value}>{value}%+</option>)}
          </select>
        </div>
      </div>

      {error && <div role="alert" className="rounded-lg bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</div>}
      {success && <div role="status" className="rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-700">{success}</div>}
      {profileQuery.isError && <div role="alert" className="rounded-lg bg-rose-50 px-4 py-3 text-sm text-rose-700">Search profile could not be loaded: {profileQuery.error.message}</div>}

      {jobsQuery.isLoading ? <div className="rounded-xl bg-white p-8 text-center text-slate-500">Loading jobs...</div>
        : jobsQuery.isError ? <div className="rounded-xl bg-white p-8 text-center text-rose-600">{jobsQuery.error.message}</div>
        : summary.total === 0 && !summary.skipped ? (
          <div className="rounded-xl border border-dashed border-slate-300 bg-white p-12 text-center">
            <div className="text-lg font-semibold text-slate-800">Your Job Feed is empty</div>
            <p className="mt-2 text-sm text-slate-500">Set up Job Sources to receive jobs automatically, or paste one yourself.</p>
            <button onClick={openImport} className="mt-4 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white">Import your first job</button>
          </div>
        ) : jobs.length === 0 ? <div className="rounded-xl bg-white p-8 text-center text-slate-500">No jobs match these filters.</div>
        : (
          <div className="space-y-3">
            {jobs.map((job) => (
              <JobCard
                key={job.id}
                job={job}
                busy={statusMutation.isPending || transferMutation.isPending || describeMutation.isPending || deleteMutation.isPending}
                onDelete={(item) => { if (window.confirm(`Delete "${item.title}" at ${item.company_name}? It will not come back from later alerts.`)) deleteMutation.mutate(item.id); }}
                onDescribe={(id, description) => describeMutation.mutate({ id, description })}
                onStatus={(id, next) => statusMutation.mutate({ id, status: next })}
                onTransfer={(id) => transferMutation.mutate(id)}
                onOpen={(id) => navigate('/opportunities/' + id)}
              />
            ))}
          </div>
        )}

      {sourcesOpen && (
        <Modal title="Job Sources" onClose={() => { setSourcesOpen(false); refresh(); }}>
          <JobSources api={api} />
        </Modal>
      )}

      {pasteOpen && (
        <Modal title="Paste a post" onClose={closePaste}>
          <PastePost initialText={sharedPost()} onRead={fillFromPost} />
        </Modal>
      )}

      {importOpen && (
        <Modal title="Import Job" onClose={() => setImportOpen(false)}>
          <form onSubmit={(e) => { e.preventDefault(); importMutation.mutate({ job: jobForm, person: contact }); }} className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field required label="Job Title *" value={jobForm.title} onChange={setJob('title')} />
              <Field required label="Company *" value={jobForm.company_name} onChange={setJob('company_name')} />
              <Field label="Location" value={jobForm.location} onChange={setJob('location')} />
              <Field label="Employment Type" value={jobForm.employment_type} onChange={setJob('employment_type')} />
              <Field label="Job URL" type="url" value={jobForm.source_url} onChange={setJob('source_url')} />
              <Field label="Posted Date" type="date" value={jobForm.posted_date} onChange={setJob('posted_date')} />
              <Field label="Applicants" type="number" min="0" value={jobForm.applicant_count} onChange={setJob('applicant_count')} />
              <Field label="Salary" value={jobForm.salary_text} onChange={setJob('salary_text')} />
            </div>
            <label className="block text-sm font-medium text-slate-700">Job Description *<textarea required rows={7} value={jobForm.description} onChange={(e) => setJob('description')(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 p-3 text-sm" /></label>
            {contact && (
              <label className="flex items-start gap-2 rounded-lg bg-slate-50 p-3 text-sm text-slate-700">
                <input type="checkbox" className="mt-1" checked={contact.add} onChange={(e) => setContact({ ...contact, add: e.target.checked })} />
                <span>Also add {contact.person_name}{contact.company ? ` (${contact.company})` : ''} to Outreach</span>
              </label>
            )}
            {importMutation.isError && <p role="alert" className="text-sm text-rose-700">{importMutation.error.message}</p>}
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setImportOpen(false)} className="rounded-lg border px-4 py-2 text-sm">Cancel</button>
              <button disabled={importMutation.isPending} className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white">{importMutation.isPending ? 'Importing...' : 'Import & Match'}</button>
            </div>
          </form>
        </Modal>
      )}

      {profileForm && (
        <Modal title="Search Profile" onClose={() => setProfileForm(null)}>
          <form onSubmit={(e) => { e.preventDefault(); profileMutation.mutate(toPayload(profileForm)); }} className="space-y-3">
            <Field label="Profile Name" value={profileForm.name} onChange={setField('name')} />
            {LIST_FIELDS.map(([key, label]) => <ListField key={key} label={label} value={profileForm[key]} onChange={setField(key)} />)}
            <h4 className="pt-2 text-sm font-bold text-slate-900">Your background</h4>
            <p className="text-xs text-slate-500">Jobs are scored only against what you list here and in Matching Keywords.</p>
            <Field label="Years of Experience" type="number" min="0" value={profileForm.years_experience} onChange={setField('years_experience')} />
            {CANDIDATE_FIELDS.map(([key, label]) => <ListField key={key} label={label} value={profileForm[key]} onChange={setField(key)} />)}
            <div className="grid grid-cols-2 gap-3">
              <Field label="Minimum Match Score" type="number" min="0" value={profileForm.min_match_score} onChange={setField('min_match_score')} />
              <Field label="Max Applicants" type="number" min="0" value={profileForm.max_applicants} onChange={setField('max_applicants')} />
            </div>
            <label className="flex items-center gap-2 text-sm text-slate-700"><input type="checkbox" checked={profileForm.immediate_joiner_priority} onChange={(e) => setField('immediate_joiner_priority')(e.target.checked)} />I can join immediately; highlight postings that ask for that</label>
            {profileMutation.isError && <p role="alert" className="text-sm text-rose-700">{profileMutation.error.message}</p>}
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setProfileForm(null)} className="rounded-lg border px-4 py-2 text-sm">Cancel</button>
              <button disabled={profileMutation.isPending} className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white">{profileMutation.isPending ? 'Saving...' : 'Save Profile'}</button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}

function Field({ label, value, onChange, type = 'text', ...rest }) {
  return <label className="block text-sm font-medium text-slate-700">{label}<input type={type} value={value} onChange={(e) => onChange(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none" {...rest} /></label>;
}

function ListField({ label, value, onChange }) {
  return <label className="block text-sm font-medium text-slate-700">{label}<textarea rows={3} value={value} onChange={(e) => onChange(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 p-2 text-sm" /><span className="text-xs text-slate-400">One item per line</span></label>;
}

// Sits above the mobile navigation bar (z-50).
function Modal({ title, onClose, children }) {
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/40 p-3">
      <div role="dialog" aria-label={title} className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-xl bg-white p-5 shadow-xl">
        <div className="mb-4 flex items-center justify-between"><h3 className="text-lg font-semibold">{title}</h3><button type="button" aria-label="Close" onClick={onClose} className="rounded p-2 text-slate-500 hover:bg-slate-100">✕</button></div>
        {children}
      </div>
    </div>
  );
}
