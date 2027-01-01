import React from 'react';
import { downloadFile, interviewCalendar } from '../lib/exports';

// Shown only for an interview that is still to come.
export default function AddToCalendar({ interview, company, jobTitle, className }) {
  const status = interview?.status;
  if (status === 'CANCELLED' || status === 'COMPLETED' || !(new Date(interview?.interview_date) > new Date())) return null;

  const download = () => {
    const calendar = interviewCalendar(interview, { company, jobTitle });
    const name = (company || 'interview').replace(/[^a-z0-9_-]+/gi, '_');
    if (calendar) downloadFile(`Interview_${name}.ics`, calendar, 'text/calendar;charset=utf-8');
  };

  return (
    <button type="button" onClick={download} className={className || 'text-xs font-semibold text-indigo-600 hover:underline'}>
      Add to calendar
    </button>
  );
}
