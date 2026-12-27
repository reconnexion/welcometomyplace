type CalendarEvent = {
  id: string;
  name: string;
  startTime: string;
  endTime: string;
};

const encoder = new TextEncoder();

const calendarDate = (date: Date) => date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');

const escapeText = (value: string) => value.replace(/([\\,;])/g, '\\$1').replace(/\r\n?|\n/g, '\\n');

// iCalendar lines are limited to 75 UTF-8 bytes, including the space on continuation lines.
const foldLine = (line: string) => {
  let result = '';
  let length = 0;
  for (const char of line) {
    const bytes = encoder.encode(char).length;
    if (length + bytes > 75) {
      result += '\r\n ';
      length = 1;
    }
    result += char;
    length += bytes;
  }
  return result;
};

export const eventCalendar = async (event: CalendarEvent) => {
  // The UID should survive edits without exposing the Pod URL. Never include an invitation link.
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(event.id));
  const uid = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');

  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Welcome to my place//Events//EN',
    'BEGIN:VEVENT',
    'UID:' + uid,
    'DTSTAMP:' + calendarDate(new Date()),
    'DTSTART:' + calendarDate(new Date(event.startTime)),
    'DTEND:' + calendarDate(new Date(event.endTime)),
    'CLASS:PRIVATE',
    foldLine('SUMMARY:' + escapeText(event.name)),
    'END:VEVENT',
    'END:VCALENDAR',
    ''
  ].join('\r\n');
};

export const downloadEvent = async (event: CalendarEvent) => {
  const contents = await eventCalendar(event);
  const url = URL.createObjectURL(new Blob([contents], { type: 'text/calendar;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'event.ics';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};
