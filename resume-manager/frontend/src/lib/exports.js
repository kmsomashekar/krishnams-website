// Files built in the browser: interview calendar entries and the opportunities CSV.

const INTERVIEW_MINUTES = 60;

const icsText = (value) => String(value).replace(/\\/g, '\\\\').replace(/[;,]/g, '\\$&').replace(/\r?\n/g, '\\n');
const icsTime = (date) => date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');

// A calendar line may not exceed 75 bytes; longer ones continue after a space.
function fold(line) {
  const encoder = new TextEncoder();
  const parts = [''];
  let size = 0;
  for (const char of line) {
    const bytes = encoder.encode(char).length;
    if (size + bytes > 74) {
      parts.push('');
      size = 0;
    }
    parts[parts.length - 1] += char;
    size += bytes;
  }
  return parts.join('\r\n ');
}

// Returns null when the interview has no usable date.
export function interviewCalendar(interview, { company, jobTitle } = {}, now = new Date()) {
  const start = new Date(interview?.interview_date || '');
  if (Number.isNaN(start.getTime())) return null;
  const round = interview.round_title || `Round ${interview.round_number || 1}`;
  const description = [jobTitle, round, interview.interviewer_names && `With ${interview.interviewer_names}`]
    .filter(Boolean)
    .join('\n');

  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Job Search Manager//EN',
    'BEGIN:VEVENT',
    `UID:${interview.id}@job-search-manager`,
    `DTSTAMP:${icsTime(now)}`,
    `DTSTART:${icsTime(start)}`,
    `DTEND:${icsTime(new Date(start.getTime() + INTERVIEW_MINUTES * 60000))}`,
    `SUMMARY:${icsText(`Interview: ${company || 'Company'} (${round})`)}`,
    `DESCRIPTION:${icsText(description)}`,
    'BEGIN:VALARM',
    'ACTION:DISPLAY',
    'DESCRIPTION:Interview reminder',
    'TRIGGER:-PT1H',
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
  ].map(fold).join('\r\n') + '\r\n';
}

// Quoted, and never read by a spreadsheet as a formula.
function csvCell(value) {
  let text = value === null || value === undefined ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

export function opportunitiesCsv(opportunities, statusLabel = (status) => status) {
  const columns = [
    ['Company', (o) => o.company_name],
    ['Role', (o) => o.job_title],
    ['Status', (o) => statusLabel(o.status)],
    ['Priority', (o) => o.priority],
    ['Date identified', (o) => o.date_identified],
    ['Date applied', (o) => o.date_applied],
    ['Last updated', (o) => o.updated_at?.slice(0, 10)],
    ['Application link', (o) => o.application_url],
    ['Notes', (o) => o.notes],
  ];
  const rows = [columns.map(([name]) => name), ...opportunities.map((o) => columns.map(([, get]) => get(o)))];
  return rows.map((row) => row.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

export function downloadFile(filename, content, type) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
