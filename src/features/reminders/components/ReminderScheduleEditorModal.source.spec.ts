import assert from 'node:assert/strict';
import { test } from 'node:test';

import { assertSourceIncludes, readSource } from '../../../test-utils/sourceAssertions';

const source = readSource(import.meta.url, './ReminderScheduleEditorModal.tsx');

test('schedule edit fields are labeled and completion follows the editing content', () => {
  assertSourceIncludes(source, [
    /<Text style=\{styles\.sheetTitle\}>日時を変更<\/Text>/,
    /name="calendar-outline"/,
    /<Text style=\{styles\.scheduleFieldTag\}>日付<\/Text>/,
    /name="time-outline"/,
    /<Text style=\{styles\.scheduleFieldTag\}>時刻<\/Text>/,
  ]);

  const dateField = source.indexOf('accessibilityLabel="日付を変更"');
  const timeField = source.indexOf('accessibilityLabel="時刻を変更"');
  const previousNotice = source.indexOf('{previousNoticeText}');
  const completion = source.indexOf('accessibilityLabel="日時変更を完了"');

  assert.ok(dateField >= 0 && dateField < timeField, 'date and time fields should remain ordered');
  assert.ok(timeField < previousNotice, 'editing content should precede the notice');
  assert.ok(previousNotice < completion, 'completion should follow the editing content');
});
