import assert from 'node:assert/strict';
import { test } from 'node:test';

import { assertSourceIncludes, readSource } from '../../test-utils/sourceAssertions';

const source = readSource(import.meta.url, './TimePickerModal.tsx');

test('time picker uses platform native display styles', () => {
  assertSourceIncludes(source, [
    /import \{ Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View \}/,
    /const timePickerDisplay = Platform\.select/,
    /ios: 'spinner'/,
    /android: 'default'/,
    /display=\{timePickerDisplay\}/,
  ]);
});

test('time picker commits once from its local draft', () => {
  assertSourceIncludes(source, [
    /onConfirm: \(value: string\) => void;/,
    /const \[draftTime, setDraftTime\] = useState\(value\);/,
    /setDraftTime\(format\(selectedTime, 'HH:mm'\)\);/,
    /onConfirm\(draftTime\);/,
    /label="この時刻にする"/,
  ]);
});

test('time picker derives pickerValue from draftTime and visible on iOS so parent rerenders do not rewind wheel position', () => {
  const pickerValueBlock = source.slice(
    source.indexOf('const pickerValue = useMemo'),
    source.indexOf('const handleChange = useCallback'),
  );

  assertSourceIncludes(pickerValueBlock, [/\[draftTime, visible\]/]);
  assert.equal(pickerValueBlock.includes('draftTime'), true);
});
