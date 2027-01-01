import React, { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { post } from '../lib/api';

// Reads a pasted post. The details are only filled into the import form, so
// they are always checked before anything is saved.
export default function PastePost({ initialText = '', onRead }) {
  const [text, setText] = useState(initialText);
  const read = useMutation({
    mutationFn: () => post('/api/v1/assist/parse-post', { text }),
    onSuccess: (found) => onRead(found, text),
  });
  return (
    <form onSubmit={(e) => { e.preventDefault(); read.mutate(); }} className="space-y-3">
      <p className="text-sm text-slate-600">Copy a LinkedIn post or message about an opening and paste it here. The text is sent to your Gemini AI to pick out the details.</p>
      <textarea required rows={9} aria-label="Post or message" value={text} onChange={(e) => setText(e.target.value)} className="w-full rounded-lg border border-slate-300 p-3 text-sm" />
      {read.isError && <p role="alert" className="text-sm text-rose-700">{read.error.message}</p>}
      <div className="flex justify-end">
        <button disabled={read.isPending} className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{read.isPending ? 'Reading...' : 'Read post'}</button>
      </div>
    </form>
  );
}
