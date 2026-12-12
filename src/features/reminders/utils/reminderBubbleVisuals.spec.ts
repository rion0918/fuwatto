import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  COMPACT_BUBBLE_THRESHOLD,
  MAX_BUBBLE_FONT_SCALE,
  getReminderBubbleDimensions,
  getReminderBubbleTypography,
  getReminderTitleVisualLength,
  resolveReminderBubbleDensity,
} from './reminderBubbleVisuals';

test('shared reminder bubble visuals measure Japanese and English titles consistently', () => {
  assert.equal(getReminderTitleVisualLength('ABC あ'), 3.21);
  assert.equal(getReminderTitleVisualLength('ななよ'), 3);
});

test('shared reminder bubble typography keeps short titles prominent and centered in one line', () => {
  const typography = getReminderBubbleTypography(116, 116, 3);

  assert.equal(typography.titleFontSize, 18);
  assert.equal(typography.titleLineCount, 1);
  assert.equal(typography.titleAdjustsFontSizeToFit, false);
  assert.equal(typography.timeFontSize, 11);
});

test('shared reminder bubble typography limits long titles to two lines without shrinking', () => {
  const typography = getReminderBubbleTypography(181, 116, 30);

  assert.equal(typography.titleFontSize, 13);
  assert.equal(typography.titleLineCount, 2);
  assert.equal(typography.titleAdjustsFontSizeToFit, false);
  assert.equal(typography.titleMinFontScale, 1);
  assert.equal(typography.titleEllipsizeMode, 'tail');
  assert.ok(typography.bubblePadding >= 8);
});

test('long bubbles stay close to round while preserving a readable minimum size', () => {
  const dimensions = getReminderBubbleDimensions(38, 390, 622);

  assert.ok(dimensions.height >= 140);
  assert.ok(dimensions.width / dimensions.height <= 1.15);
  assert.ok(dimensions.width / dimensions.height >= 1);
});

test('title length boundaries keep the minimum readable font size', () => {
  const boundaries: [number, number][] = [
    [1, 18],
    [4, 18],
    [5, 16],
    [12, 16],
    [13, 13],
    [24, 13],
    [25, 13],
    [39, 13],
    [40, 13],
  ];

  for (const [visualLength, expectedFontSize] of boundaries) {
    const typography = getReminderBubbleTypography(148, 148, visualLength);
    const dimensions = getReminderBubbleDimensions(visualLength, 390, 622);

    assert.equal(typography.titleFontSize, expectedFontSize);
    assert.equal(typography.titleLineCount, visualLength <= 4 ? 1 : 2);
    assert.equal(typography.titleEllipsizeMode, 'tail');
    assert.equal(typography.titleMinFontScale, 1);
    assert.equal(typography.titleAdjustsFontSizeToFit, false);
    assert.ok(dimensions.width / dimensions.height <= 1.15);
  }
});

test('bubble typography caps font scaling and constrains time to one tail-ellipsized line', () => {
  const typography = getReminderBubbleTypography(112, 112, 8);

  assert.equal(typography.titleMaxFontSizeMultiplier, 1.3);
  assert.equal(typography.timeMaxFontSizeMultiplier, 1.3);
  assert.equal(typography.timeLineCount, 1);
  assert.equal(typography.timeEllipsizeMode, 'tail');
});

test('bubble dimensions expand for enlarged font scale on narrow boards while keeping 1.0x unchanged', () => {
  const normal = getReminderBubbleDimensions(8, 343, 560, undefined, 1);
  const enlarged = getReminderBubbleDimensions(8, 343, 560, undefined, 1.3);

  assert.equal(normal.height, 112);
  assert.ok(enlarged.height > normal.height);
});

test('long and veryLong bubbles size to two rendered lines without overestimating height', () => {
  const longNormal = getReminderBubbleDimensions(13, 390, 622, undefined, 1);
  const veryLongNormal = getReminderBubbleDimensions(25, 390, 622, undefined, 1);

  assert.equal(longNormal.height, 124);
  assert.equal(longNormal.width, 136);
  assert.equal(veryLongNormal.height, 140);
  assert.equal(veryLongNormal.width, 161);
});

test('two-tier density tightens bubble dimensions and padding for 7 to 12 items while keeping font size bounds', () => {
  assert.equal(COMPACT_BUBBLE_THRESHOLD, 7);
  assert.equal(resolveReminderBubbleDensity(1), 'spacious');
  assert.equal(resolveReminderBubbleDensity(6), 'spacious');
  assert.equal(resolveReminderBubbleDensity(7), 'compact');
  assert.equal(resolveReminderBubbleDensity(12), 'compact');

  for (const visualLength of [3, 8, 16, 28]) {
    const spacious = getReminderBubbleDimensions(visualLength, 390, 545, undefined, 1, 'spacious');
    const compact = getReminderBubbleDimensions(visualLength, 390, 545, undefined, 1, 'compact');
    const spaciousTypography = getReminderBubbleTypography(
      spacious.width,
      spacious.height,
      visualLength,
      'spacious',
    );
    const compactTypography = getReminderBubbleTypography(
      compact.width,
      compact.height,
      visualLength,
      'compact',
    );

    assert.ok(compact.height < spacious.height);
    assert.ok(compact.width < spacious.width);
    assert.equal(compactTypography.titleFontSize, spaciousTypography.titleFontSize);
    assert.equal(compactTypography.timeFontSize, spaciousTypography.timeFontSize);
    assert.equal(compactTypography.titleMaxFontSizeMultiplier, MAX_BUBBLE_FONT_SCALE);
    assert.equal(compactTypography.timeMaxFontSizeMultiplier, MAX_BUBBLE_FONT_SCALE);
    assert.ok(compactTypography.bubblePadding >= 8);
    assert.ok(compactTypography.bubblePadding <= spaciousTypography.bubblePadding);
  }
});

test('narrow 360dp boards with enlarged font scale (1.2x-1.3x) prevent vertical text clipping', () => {
  for (const density of ['spacious', 'compact'] as const) {
    for (const visualLength of [3, 8, 16, 28]) {
      for (const fontScale of [1.2, 1.3]) {
        const dimensions = getReminderBubbleDimensions(
          visualLength,
          360,
          513,
          undefined,
          fontScale,
          density,
        );
        const typography = getReminderBubbleTypography(
          dimensions.width,
          dimensions.height,
          visualLength,
          density,
        );
        const requiredTextHeight =
          typography.titleLineCount * typography.titleLineHeight * fontScale +
          typography.timeMarginTop +
          (typography.timeFontSize + 4) * fontScale;
        const availableInnerHeight = dimensions.height - typography.bubblePadding * 2;

        assert.ok(
          availableInnerHeight >= requiredTextHeight,
          `${density} len=${visualLength} scale=${fontScale}: inner=${availableInnerHeight} < text=${requiredTextHeight}`,
        );
        assert.ok(dimensions.width / dimensions.height <= 1.15);
      }
    }
  }
});
