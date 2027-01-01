import React from 'react';
import { useMutation } from '@tanstack/react-query';
import { post } from '../lib/api';

export default function DailyEmail() {
  const test = useMutation({ mutationFn: () => post('/api/v1/digest/test', {}) });
  return (
    <div className="bg-white shadow rounded-lg p-6 border border-gray-200">
      <h2 className="text-lg font-medium text-gray-900 mb-2">Daily email</h2>
      <p className="text-sm text-gray-600 mb-4">
        Sent at 7:00 AM India time to your sign-in address when there are new jobs, follow-ups due, interviews or applications about to close.
      </p>
      <button type="button" disabled={test.isPending} onClick={() => test.mutate()} className="px-4 py-2 text-sm font-medium rounded-md text-white bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50">
        {test.isPending ? 'Sending...' : 'Send one now'}
      </button>
      {test.isSuccess && <p role="status" className="mt-3 text-sm text-emerald-700">Sent to {test.data.to}.</p>}
      {test.isError && <p role="alert" className="mt-3 text-sm text-rose-700">{test.error.message}</p>}
    </div>
  );
}
