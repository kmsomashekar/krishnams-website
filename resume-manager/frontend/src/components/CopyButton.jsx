import React, { useState } from 'react';

export default function CopyButton({ text }) {
  const [label, setLabel] = useState('Copy');
  const copy = async () => {
    try { await navigator.clipboard.writeText(text); setLabel('Copied'); }
    catch (_) { setLabel('Select the text to copy it'); }
    setTimeout(() => setLabel('Copy'), 3000);
  };
  return <button type="button" onClick={copy} className="text-xs font-semibold text-indigo-700 hover:underline">{label}</button>;
}
