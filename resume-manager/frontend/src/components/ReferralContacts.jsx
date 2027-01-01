import React from 'react';
import { Link } from 'react-router-dom';
import { useMutation } from '@tanstack/react-query';
import { post } from '../lib/api';
import CopyButton from './CopyButton';

// "Who do I know there?" with a referral message drafted on request.
export default function ReferralContacts({ contacts, jobTitle, companyName }) {
  const draft = useMutation({
    mutationFn: (contact) => post('/api/v1/assist/referral-message', { contact_id: contact.id, job_title: jobTitle, company_name: companyName }),
  });
  if (!contacts?.length) return null;
  return (
    <div className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm">
      <div className="font-semibold text-emerald-900">You know {contacts.length === 1 ? 'someone' : `${contacts.length} people`} at {companyName}</div>
      <ul className="mt-1 space-y-1">
        {contacts.map((contact) => (
          <li key={contact.id} className="flex flex-wrap items-center gap-3">
            <Link to={`/outreach?contact=${contact.id}`} className="font-medium text-slate-900 hover:underline">{contact.person_name}</Link>
            <button type="button" disabled={draft.isPending} onClick={() => draft.mutate(contact)} className="text-xs font-semibold text-indigo-700 hover:underline disabled:opacity-50">
              {draft.isPending && draft.variables?.id === contact.id ? 'Drafting...' : 'Draft referral message'}
            </button>
          </li>
        ))}
      </ul>
      {draft.isError && <p role="alert" className="mt-2 text-rose-700">{draft.error.message}</p>}
      {draft.data && (
        <div className="mt-2 rounded-lg border border-slate-200 bg-white p-3">
          <p className="whitespace-pre-wrap text-slate-700">{draft.data.message}</p>
          <div className="mt-2"><CopyButton text={draft.data.message} /></div>
        </div>
      )}
    </div>
  );
}
