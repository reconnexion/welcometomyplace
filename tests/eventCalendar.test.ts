import { test } from 'node:test';
import assert from 'node:assert/strict';
import { eventCalendar } from '../frontend/src/utils/eventCalendar.ts';

const event = {
  id: 'https://example.org/events/1',
  name: 'Community lunch',
  startTime: '2027-03-28T01:30:00+01:00',
  endTime: '2027-03-28T04:15:00+02:00'
};

test('uses UTC across a daylight saving change and keeps a stable, opaque event UID', async () => {
  const result = await eventCalendar(event);
  assert.ok(result.startsWith('BEGIN:VCALENDAR\r\nVERSION:2.0\r\n'));
  assert.ok(result.endsWith('END:VEVENT\r\nEND:VCALENDAR\r\n'));
  assert.match(result, /DTSTAMP:\d{8}T\d{6}Z\r\n/);
  assert.ok(result.includes('DTSTART:20270328T003000Z\r\nDTEND:20270328T021500Z\r\n'));
  assert.ok(!result.includes(event.id));
  const uid = (data: string) => data.split('\r\n').find(line => line.startsWith('UID:'));
  assert.ok(uid(result));
  assert.equal(uid(result), uid(await eventCalendar({ ...event, name: 'New name' })));
  assert.notEqual(uid(result), uid(await eventCalendar({ ...event, id: 'https://example.org/events/2' })));
});

test('escapes event text and folds long lines by UTF-8 byte length', async () => {
  const suffix = 'Café 🫶'.repeat(16);
  const result = await eventCalendar({ ...event, name: 'Meal, tea; A\\B\r\nLOCATION:extra ' + suffix });
  for (const line of result.split('\r\n')) assert.ok(Buffer.byteLength(line) <= 75);
  const summary = result.replace(/\r\n /g, '').split('\r\n').find(line => line.startsWith('SUMMARY:'));
  assert.equal(summary, 'SUMMARY:Meal\\, tea\\; A\\\\B\\nLOCATION:extra ' + suffix);
  assert.ok(!result.includes('\r\nLOCATION:'));
});
