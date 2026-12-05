import assert from 'node:assert/strict';
import { test } from 'node:test';

import { assertSourceIncludes, readSource } from '../../../test-utils/sourceAssertions';
import {
  getReminderBubbleDimensions,
  resolveReminderBubbleDensity,
} from '../utils/reminderBubbleVisuals';
import {
  DENSE_FLOATING_SLOTS,
  FLOATING_SLOTS,
  MAX_DENSE_SOFT_OVERLAP_RATIO,
  MAX_EDGE_CLEARANCE,
  MAX_SOFT_OVERLAP_RATIO,
  MIN_EDGE_CLEARANCE,
  getEdgeClearance,
  getTemporalYRatio,
  getVerticalEdgeClearance,
  makeGridSlots,
  makeFittingBubbleLayout,
  makeLayoutForItem,
  resolveBoardSizeMeasurement,
  resolveEmptyBoardMetrics,
} from './reminderBubbleLayout';

const boardSource = readSource(import.meta.url, './ReminderBubbleBoard.tsx');
const layoutSource = readSource(import.meta.url, './reminderBubbleLayout.ts');

test('frozen board measurement accepts empty-to-populated resize but pins the same mode', () => {
  const emptyBoardSize = { width: 350, height: 620 };
  const populatedBoardSize = { width: 350, height: 516 };

  assert.deepEqual(
    resolveBoardSizeMeasurement(emptyBoardSize, populatedBoardSize, {
      freezeLayout: true,
      contentModeChanged: true,
    }),
    populatedBoardSize,
  );
  assert.deepEqual(
    resolveBoardSizeMeasurement(emptyBoardSize, populatedBoardSize, {
      freezeLayout: true,
      contentModeChanged: false,
    }),
    emptyBoardSize,
  );
  assert.deepEqual(
    resolveBoardSizeMeasurement(emptyBoardSize, populatedBoardSize, {
      freezeLayout: false,
      contentModeChanged: false,
    }),
    populatedBoardSize,
  );
});

test('home timeline centers the first bubble and expands from near to distant deadlines', () => {
  assert.equal(getTemporalYRatio(0, 1, 'homeTimeline'), 0.5);
  assert.equal(getTemporalYRatio(0, 2, 'homeTimeline'), 0.35);
  assert.equal(getTemporalYRatio(1, 2, 'homeTimeline'), 0.65);
  assert.equal(getTemporalYRatio(0, 4, 'homeTimeline'), 0.3);
  assert.equal(getTemporalYRatio(3, 4, 'homeTimeline'), 0.67);
  assert.equal(getTemporalYRatio(0, 5, 'homeTimeline'), 0.206);
  assert.equal(getTemporalYRatio(4, 5, 'homeTimeline'), 0.76);
  assert.equal(getTemporalYRatio(0, 6, 'homeTimeline'), 0.125);
  assert.equal(getTemporalYRatio(5, 6, 'homeTimeline'), 0.84);
  assert.equal(getTemporalYRatio(0, 7, 'homeTimeline'), 0.056);
  assert.equal(getTemporalYRatio(6, 7, 'homeTimeline'), 0.92);
  assert.equal(getTemporalYRatio(0, 8, 'homeTimeline'), 0);
  assert.equal(getTemporalYRatio(7, 8, 'homeTimeline'), 1);
  assert.equal(getTemporalYRatio(0, 12, 'homeTimeline'), 0);
  assert.equal(getTemporalYRatio(11, 12, 'homeTimeline'), 1);
  assert.equal(getTemporalYRatio(0, 13, 'homeTimeline'), 0);
  assert.equal(getTemporalYRatio(12, 13, 'homeTimeline'), 1);

  for (const count of [2, 5, 6, 7, 8, 12, 13]) {
    const ratios = Array.from({ length: count }, (_, index) =>
      getTemporalYRatio(index, count, 'homeTimeline'),
    );

    for (let index = 1; index < ratios.length; index += 1) {
      assert.ok(ratios[index] >= ratios[index - 1]);
    }
  }
});

test('dense home timeline narrows only vertical clearance within the selected safe gap', () => {
  const scenarios = [
    { boardSize: { width: 288, height: 258 }, expectedVerticalClearance: 6 },
    { boardSize: { width: 350, height: 534 }, expectedVerticalClearance: 9 },
    { boardSize: { width: 390, height: 622 }, expectedVerticalClearance: 10 },
  ];

  for (const { boardSize, expectedVerticalClearance } of scenarios) {
    const standardClearance = getEdgeClearance(boardSize);

    assert.equal(getVerticalEdgeClearance(boardSize, 'natural', 12), standardClearance);
    assert.equal(getVerticalEdgeClearance(boardSize, 'homeTimeline', 4), standardClearance);
    assert.equal(getVerticalEdgeClearance(boardSize, 'homeTimeline', 5), expectedVerticalClearance);
    assert.ok(14 + expectedVerticalClearance >= 20);
    assert.ok(14 + expectedVerticalClearance <= 28);
    assert.ok(12 + expectedVerticalClearance >= 18);
    assert.ok(12 + expectedVerticalClearance <= 26);
  }
});

test('natural search layout remains unchanged while home layouts stay inside the measured board', () => {
  assert.equal(getTemporalYRatio(0, 1), 0.36);
  assert.equal(getTemporalYRatio(0, 2), 0.22);
  assert.equal(getTemporalYRatio(1, 2), 0.5);

  for (let index = 0; index < 12; index += 1) {
    const ratio = getTemporalYRatio(index, 12);
    assert.ok(ratio >= 0.18 && ratio <= 0.68);
  }

  for (const slot of [...FLOATING_SLOTS, ...DENSE_FLOATING_SLOTS]) {
    assert.ok(slot.y >= 0.14 && slot.y <= 0.8);
  }

  const scenarios = [
    { boardSize: { width: 288, height: 258 }, count: 1, itemSize: 98 },
    { boardSize: { width: 350, height: 534 }, count: 2, itemSize: 110 },
    { boardSize: { width: 350, height: 534 }, count: 5, itemSize: 90 },
    { boardSize: { width: 350, height: 534 }, count: 6, itemSize: 98 },
    { boardSize: { width: 350, height: 534 }, count: 7, itemSize: 90 },
    { boardSize: { width: 350, height: 534 }, count: 8, itemSize: 90 },
    { boardSize: { width: 390, height: 622 }, count: 12, itemSize: 90 },
  ];

  for (const { boardSize, count, itemSize } of scenarios) {
    const placedBubbles: { size: number; centerX: number; centerY: number }[] = [];
    const itemLayouts: { centerX: number; centerY: number; top: number }[] = [];
    const horizontalClearance = getEdgeClearance(boardSize);
    const verticalClearance = getVerticalEdgeClearance(boardSize, 'homeTimeline', count);

    for (let index = 0; index < count; index += 1) {
      const layout = makeLayoutForItem(
        `reminder-${count}-${index}`,
        { width: itemSize, height: itemSize, collisionSize: itemSize },
        boardSize,
        placedBubbles,
        index,
        index,
        count,
        'homeTimeline',
      );

      assert.ok(layout.left >= horizontalClearance);
      assert.ok(layout.left + itemSize <= boardSize.width - horizontalClearance);
      assert.ok(layout.top >= verticalClearance);
      assert.ok(layout.top + itemSize <= boardSize.height - verticalClearance);
      itemLayouts.push(layout);
    }

    if (count >= 8) {
      assert.equal(itemLayouts[0]?.top, verticalClearance);
      assert.equal(
        (itemLayouts[itemLayouts.length - 1]?.top ?? 0) + itemSize,
        boardSize.height - verticalClearance,
      );
    }

    for (let index = 1; index < itemLayouts.length; index += 1) {
      assert.ok(itemLayouts[index].centerY >= itemLayouts[index - 1].centerY);
    }

    for (let firstIndex = 0; firstIndex < itemLayouts.length; firstIndex += 1) {
      for (let secondIndex = firstIndex + 1; secondIndex < itemLayouts.length; secondIndex += 1) {
        const distance = Math.hypot(
          itemLayouts[firstIndex].centerX - itemLayouts[secondIndex].centerX,
          itemLayouts[firstIndex].centerY - itemLayouts[secondIndex].centerY,
        );

        assert.ok(distance >= itemSize * 0.28);
      }
    }

    if (count === 12) {
      const overflowSize = 90;
      const overflowLayout = makeLayoutForItem(
        'overflow-4',
        { width: overflowSize, height: overflowSize, collisionSize: overflowSize },
        boardSize,
        placedBubbles,
        count,
        count,
        count + 1,
        'homeTimeline',
      );
      const lastItemLayout = itemLayouts[itemLayouts.length - 1];

      assert.ok(lastItemLayout);
      assert.ok(overflowLayout.centerY >= lastItemLayout.centerY);
      assert.ok(overflowLayout.top >= verticalClearance);
      assert.ok(overflowLayout.top + overflowSize <= boardSize.height - verticalClearance);
    }
  }

  assertSourceIncludes(boardSource, [
    /verticalLayoutMode\?: BubbleVerticalLayoutMode/,
    /verticalLayoutMode = 'natural'/,
    /compactDateLabel=\{verticalLayoutMode === 'homeTimeline'\}/,
    /verticalLayoutMode/,
    /resolveBoardSizeMeasurement/,
  ]);
  assert.equal(boardSource.includes('alignToBottom'), false);
  assert.equal(boardSource.includes('getBottomAlignmentOffset'), false);
  assertSourceIncludes(layoutSource, [/export function resolveBoardSizeMeasurement/]);
});

test('overflow joins the home timeline as its final item', () => {
  const boardSize = { width: 390, height: 622 };
  const itemSize = 90;
  const timelineItemCount = 13;
  const placedBubbles: { size: number; centerX: number; centerY: number }[] = [];
  const reminderLayouts = Array.from({ length: 12 }, (_, index) =>
    makeLayoutForItem(
      `reminder-overflow-${index}`,
      { width: itemSize, height: itemSize, collisionSize: itemSize },
      boardSize,
      placedBubbles,
      index,
      index,
      timelineItemCount,
      'homeTimeline',
    ),
  );
  const overflowLayout = makeLayoutForItem(
    'overflow-4',
    { width: itemSize, height: itemSize, collisionSize: itemSize },
    boardSize,
    placedBubbles,
    12,
    12,
    timelineItemCount,
    'homeTimeline',
  );
  const verticalClearance = getVerticalEdgeClearance(boardSize, 'homeTimeline', timelineItemCount);

  assert.ok(overflowLayout.centerY >= (reminderLayouts[11]?.centerY ?? 0));
  assert.equal(overflowLayout.top + itemSize, boardSize.height - verticalClearance);
});

test('fitting layout uses the measured aspect ratio for rows without shrinking bubbles', () => {
  const scenarios = [
    { width: 288, height: 258, count: 4 },
    { width: 350, height: 534, count: 12 },
    { width: 390, height: 622, count: 13 },
    { width: 622, height: 350, count: 13 },
  ];
  for (const { width, height, count } of scenarios) {
    for (const mode of ['homeTimeline', 'natural'] as const) {
      const boardSize = { width, height };
      const items = Array.from({ length: count }, (_, index) => ({
        id: `item-${index}`,
        dimensions: { width: 96, height: 96, collisionSize: 96 },
      }));
      const layouts = makeFittingBubbleLayout(items, boardSize, mode);
      assert.ok(layouts, `${width}x${height}: ${count} bubbles (${mode})`);
      assert.equal(layouts.length, count);
      assert.deepEqual(makeFittingBubbleLayout(items, boardSize, mode), layouts);
      layouts.forEach((layout, index) => {
        assert.ok(layout.left >= getEdgeClearance(boardSize));
        assert.ok(layout.left + 96 <= width - getEdgeClearance(boardSize));
        assert.ok(layout.top >= getVerticalEdgeClearance(boardSize, mode, count));
        assert.ok(layout.top + 96 <= height - getVerticalEdgeClearance(boardSize, mode, count));
        if (mode === 'homeTimeline' && index > 0) {
          assert.ok(layout.centerY >= layouts[index - 1].centerY);
        }
        for (const other of layouts.slice(0, index)) {
          assert.ok(
            Math.hypot(layout.centerX - other.centerX, layout.centerY - other.centerY) >=
              96 * 0.84 + 10,
          );
        }
      });
    }
  }
});

test('dense bubbles have distinct heights and irregular spacing without losing capacity', () => {
  for (const mode of ['homeTimeline', 'natural'] as const) {
    const items = Array.from({ length: 12 }, (_, index) => ({
      id: `floating-${index}`,
      dimensions: { width: 96, height: 96, collisionSize: 96 },
    }));
    const layouts = makeFittingBubbleLayout(items, { width: 350, height: 534 }, mode);
    assert.ok(layouts);
    assert.equal(layouts.length, 12);
    assert.equal(new Set(layouts.map(({ centerY }) => Math.round(centerY))).size, 12);
    const gaps = layouts
      .slice(1)
      .map((layout, index) => Math.round(layout.centerY - layouts[index].centerY));
    assert.ok(new Set(gaps).size >= 6);
    assert.deepEqual(makeFittingBubbleLayout(items, { width: 350, height: 534 }, mode), layouts);
  }
});

test('fitting layout rejects oversized content and crowded boards', () => {
  const large = { id: 'large', dimensions: { width: 180, height: 160, collisionSize: 180 } };
  assert.equal(makeFittingBubbleLayout([large], { width: 180, height: 300 }, 'homeTimeline'), null);
  assert.equal(
    makeFittingBubbleLayout(
      Array.from({ length: 12 }, (_, index) => ({ ...large, id: `large-${index}` })),
      { width: 320, height: 280 },
      'homeTimeline',
    ),
    null,
  );
});

test('mixed short and forty-character bubbles stay within portrait boards in deadline order', () => {
  for (const width of [320, 360, 390, 430]) {
    const boardSize = { width, height: 622 };
    const items = [40, 4, 12, 24].map((length, index) => ({
      id: `mixed-${index}`,
      dimensions: getReminderBubbleDimensions(length, width, boardSize.height),
    }));
    const layouts = makeFittingBubbleLayout(items, boardSize, 'homeTimeline');
    assert.ok(layouts);
    layouts.forEach((layout, index) => {
      const { width: bubbleWidth, height: bubbleHeight } = items[index].dimensions;
      assert.ok(layout.left >= getEdgeClearance(boardSize));
      assert.ok(layout.left + bubbleWidth <= width - getEdgeClearance(boardSize));
      assert.ok(layout.top >= getVerticalEdgeClearance(boardSize, 'homeTimeline', items.length));
      assert.ok(
        layout.top + bubbleHeight <=
          boardSize.height - getVerticalEdgeClearance(boardSize, 'homeTimeline', items.length),
      );
      if (index > 0) assert.ok(layout.centerY >= layouts[index - 1].centerY);
    });
  }
});

test('dense home timeline fills representative safe corridors without changing deadline order', () => {
  const boardSizes = [
    { width: 288, height: 258 },
    { width: 350, height: 534 },
    { width: 390, height: 622 },
  ];

  for (const boardSize of boardSizes) {
    for (const count of [5, 6, 7, 8, 12]) {
      const itemSize = 90;
      const placedBubbles: { size: number; centerX: number; centerY: number }[] = [];
      const layouts = Array.from({ length: count }, (_, index) =>
        makeLayoutForItem(
          `representative-${boardSize.width}-${count}-${index}`,
          { width: itemSize, height: itemSize, collisionSize: itemSize },
          boardSize,
          placedBubbles,
          index,
          index,
          count,
          'homeTimeline',
        ),
      );
      const horizontalClearance = getEdgeClearance(boardSize);
      const verticalClearance = getVerticalEdgeClearance(boardSize, 'homeTimeline', count);

      for (const layout of layouts) {
        assert.ok(layout.left >= horizontalClearance);
        assert.ok(layout.left + itemSize <= boardSize.width - horizontalClearance);
        assert.ok(layout.top >= verticalClearance);
        assert.ok(layout.top + itemSize <= boardSize.height - verticalClearance);
      }

      for (let index = 1; index < layouts.length; index += 1) {
        assert.ok(layouts[index].centerY >= layouts[index - 1].centerY);
      }

      if (count >= 8) {
        assert.equal(layouts[0]?.top, verticalClearance);
        assert.equal(
          (layouts[layouts.length - 1]?.top ?? 0) + itemSize,
          boardSize.height - verticalClearance,
        );
      }
    }
  }
});

test('bubble layout grid slots remain bounded for sparse and dense boards', () => {
  for (const slots of [makeGridSlots(false), makeGridSlots(true)]) {
    for (const slot of slots) {
      assert.ok(slot.y >= 0.14 && slot.y <= 0.8);
    }
  }
});

test('empty board metrics preserve portrait proportions and fit compact landscape heights', () => {
  const portrait = resolveEmptyBoardMetrics({ width: 350, height: 620 });
  assert.equal(portrait.bubbleSize, 286);
  assert.equal(portrait.headlineMarginBottom, 32);
  assert.equal(portrait.instructionGap, 56);
  assert.equal(portrait.topPadding, 73);

  for (const boardSize of [
    { width: 622, height: 258 },
    { width: 540, height: 240 },
    { width: 320, height: 220 },
  ]) {
    const metrics = resolveEmptyBoardMetrics(boardSize);
    const totalHeight =
      metrics.topPadding +
      62 +
      metrics.headlineMarginBottom +
      metrics.bubbleSize +
      metrics.instructionGap +
      19 +
      18;
    assert.ok(metrics.bubbleSize >= 72);
    assert.ok(
      totalHeight <= boardSize.height,
      `${boardSize.width}x${boardSize.height}: ${totalHeight}`,
    );
  }
});

test('full-bleed horizontal edge clearance avoids screen-edge clipping without wasting width', () => {
  assert.equal(MIN_EDGE_CLEARANCE, 8);
  assert.equal(MAX_EDGE_CLEARANCE, 12);
  assert.equal(getEdgeClearance({ width: 288, height: 258 }), 8);
  assert.equal(getEdgeClearance({ width: 360, height: 513 }), 9);
  assert.equal(getEdgeClearance({ width: 390, height: 545 }), 10);
  assert.equal(getEdgeClearance({ width: 768, height: 900 }), 12);
});

test('homeTimeline removes bottomBoundaryPenalty while natural mode keeps it', () => {
  assertSourceIncludes(layoutSource, [
    /const bottomBoundaryPenalty =\s*verticalLayoutMode === 'homeTimeline'\s*\?\s*0/,
    /const lowerRightPenalty =\s*verticalLayoutMode === 'homeTimeline'\s*\?\s*0/,
  ]);
});

test('390x844 full-bleed board fits 10-12 standard titles and 6+ long titles without overflow', () => {
  const fullBleedBoards = [
    { width: 390, height: 545 }, // iPhone 15 Pro safe area without past entry
    { width: 390, height: 509 }, // iPhone 14 safe area with ADR 0008 past entry
  ];

  for (const boardSize of fullBleedBoards) {
    const horizontalClearance = getEdgeClearance(boardSize);

    for (const count of [10, 12]) {
      const density = resolveReminderBubbleDensity(count);
      const items = Array.from({ length: count }, (_, index) => ({
        id: `standard-${count}-${index}`,
        dimensions: getReminderBubbleDimensions(
          8,
          boardSize.width,
          boardSize.height,
          undefined,
          1,
          density,
        ),
      }));
      const layouts = makeFittingBubbleLayout(items, boardSize, 'homeTimeline');
      assert.ok(layouts, `${boardSize.width}x${boardSize.height}: ${count} standard titles`);
      assert.equal(layouts.length, count);

      const verticalClearance = getVerticalEdgeClearance(boardSize, 'homeTimeline', count);
      const allowedOverlap = count > 7 ? MAX_DENSE_SOFT_OVERLAP_RATIO : MAX_SOFT_OVERLAP_RATIO;
      layouts.forEach((layout, index) => {
        const { width, height, collisionSize } = items[index].dimensions;
        assert.ok(layout.left >= horizontalClearance);
        assert.ok(layout.left + width <= boardSize.width - horizontalClearance);
        assert.ok(layout.top >= verticalClearance);
        assert.ok(layout.top + height <= boardSize.height - verticalClearance);
        if (index > 0) assert.ok(layout.centerY >= layouts[index - 1].centerY);
        for (let otherIndex = 0; otherIndex < index; otherIndex += 1) {
          const other = layouts[otherIndex];
          const otherSize = items[otherIndex].dimensions.collisionSize;
          const minimumDistance =
            (collisionSize + otherSize) / 2 -
            Math.min(collisionSize, otherSize) * allowedOverlap +
            10;
          assert.ok(
            Math.hypot(layout.centerX - other.centerX, layout.centerY - other.centerY) >=
              minimumDistance,
          );
        }
      });
    }

    for (const visualLength of [16, 28]) {
      const count = 6;
      const density = resolveReminderBubbleDensity(count);
      const items = Array.from({ length: count }, (_, index) => ({
        id: `long-${visualLength}-${index}`,
        dimensions: getReminderBubbleDimensions(
          visualLength,
          boardSize.width,
          boardSize.height,
          undefined,
          1,
          density,
        ),
      }));
      const layouts = makeFittingBubbleLayout(items, boardSize, 'homeTimeline');
      assert.ok(layouts, `${boardSize.width}x${boardSize.height}: 6 titles len=${visualLength}`);
      assert.equal(layouts.length, 6);
    }
  }
});

test('narrow 360dp board with enlarged font scale (1.2x-1.3x) keeps bubbles non-overlapping and in bounds', () => {
  const boardSize = { width: 360, height: 513 };
  const horizontalClearance = getEdgeClearance(boardSize);

  for (const fontScale of [1.2, 1.3]) {
    for (const [label, lengths] of [
      ['8 standard', Array(8).fill(8)],
      ['6 long', Array(6).fill(16)],
      ['6 veryLong', Array(6).fill(28)],
      ['10 mixed', [3, 8, 10, 15, 6, 9, 18, 4, 11, 7]],
    ] as const) {
      const density = resolveReminderBubbleDensity(lengths.length);
      const items = lengths.map((length, index) => ({
        id: `narrow-${label}-${index}`,
        dimensions: getReminderBubbleDimensions(
          length,
          boardSize.width,
          boardSize.height,
          undefined,
          fontScale,
          density,
        ),
      }));
      const layouts = makeFittingBubbleLayout(items, boardSize, 'homeTimeline');
      assert.ok(layouts, `360x513 @${fontScale}x: ${label}`);
      const verticalClearance = getVerticalEdgeClearance(boardSize, 'homeTimeline', items.length);
      const allowedOverlap =
        items.length > 7 ? MAX_DENSE_SOFT_OVERLAP_RATIO : MAX_SOFT_OVERLAP_RATIO;

      layouts.forEach((layout, index) => {
        const { width, height, collisionSize } = items[index].dimensions;
        assert.ok(layout.left >= horizontalClearance);
        assert.ok(layout.left + width <= boardSize.width - horizontalClearance);
        assert.ok(layout.top >= verticalClearance);
        assert.ok(layout.top + height <= boardSize.height - verticalClearance);
        for (let otherIndex = 0; otherIndex < index; otherIndex += 1) {
          const other = layouts[otherIndex];
          const otherSize = items[otherIndex].dimensions.collisionSize;
          const minimumDistance =
            (collisionSize + otherSize) / 2 -
            Math.min(collisionSize, otherSize) * allowedOverlap +
            10;
          const distance = Math.hypot(
            layout.centerX - other.centerX,
            layout.centerY - other.centerY,
          );
          assert.ok(
            distance >= minimumDistance,
            `overlap between ${index} and ${otherIndex} at ${fontScale}x (${label}): dist=${distance.toFixed(1)} < min=${minimumDistance.toFixed(1)}`,
          );
        }
      });
    }
  }
});
