export const MAX_BUBBLE_FONT_SCALE = 1.3;
export const COMPACT_BUBBLE_THRESHOLD = 7;

export type ReminderBubbleDensity = 'spacious' | 'compact';

export function resolveReminderBubbleDensity(itemCount: number): ReminderBubbleDensity {
  return itemCount >= COMPACT_BUBBLE_THRESHOLD ? 'compact' : 'spacious';
}

export type ReminderBubbleTypography = {
  titleFontSize: number;
  titleLineCount: number;
  titleLineHeight: number;
  titleMinFontScale: number;
  titleMaxFontSizeMultiplier: number;
  titleAdjustsFontSizeToFit: boolean;
  titleEllipsizeMode: 'tail';
  timeFontSize: number;
  timeLineCount: number;
  timeMaxFontSizeMultiplier: number;
  timeEllipsizeMode: 'tail';
  timeMarginTop: number;
  bubblePadding: number;
};

export type ReminderBubbleDimensions = {
  width: number;
  height: number;
  collisionSize: number;
};

function clamp(value: number, min: number, max: number) {
  return Math.min(Math.max(value, min), max);
}

export function getReminderTitleVisualLength(title: string) {
  return Array.from(title.trim()).reduce((length, character) => {
    if (character.trim().length === 0) {
      return length + 0.35;
    }

    return length + (character.charCodeAt(0) <= 0x007f ? 0.62 : 1);
  }, 0);
}

function getTitleBucket(titleVisualLength: number) {
  if (titleVisualLength <= 4) return 'short';
  if (titleVisualLength <= 12) return 'medium';
  if (titleVisualLength <= 24) return 'long';
  return 'veryLong';
}

export function getReminderBubbleDimensions(
  titleVisualLength: number,
  boardWidth: number,
  boardHeight: number,
  measuredTitleHeight?: number,
  fontScale = 1,
  density: ReminderBubbleDensity = 'spacious',
): ReminderBubbleDimensions {
  const bucket = getTitleBucket(titleVisualLength);
  const isCompact = density === 'compact';
  const baseSize = isCompact
    ? bucket === 'short'
      ? 90
      : bucket === 'medium'
        ? 104
        : bucket === 'long'
          ? 114
          : 124
    : bucket === 'short'
      ? 96
      : bucket === 'medium'
        ? 112
        : bucket === 'long'
          ? 124
          : 140;
  const titleFontSize = bucket === 'short' ? 20 : bucket === 'medium' ? 18 : 16;
  const titleLineHeight = titleFontSize + 6;
  // 実描画は short が 1 行、medium/long/veryLong は 2 行省略（tail）なので過大見積りしない。
  const renderedTitleLineCount = bucket === 'short' ? 1 : 2;
  const effectiveFontScale = clamp(fontScale, 1, MAX_BUBBLE_FONT_SCALE);
  const measuredTextHeight =
    measuredTitleHeight ?? titleLineHeight * renderedTitleLineCount * effectiveFontScale;
  const paddingReserve = isCompact ? 24 : 35;
  const timeMarginTop = isCompact ? 4 : 7;
  const timeReserve = isCompact ? 20 : 22;
  const contentHeight =
    measuredTextHeight + paddingReserve + timeMarginTop + timeReserve * effectiveFontScale;
  const edgeClearance = clamp(Math.min(boardWidth, boardHeight) * 0.025, 8, 12);
  const minBubbleSize = isCompact ? 84 : 88;
  const height = Math.round(
    clamp(
      Math.max(baseSize, contentHeight),
      minBubbleSize,
      Math.max(minBubbleSize, Math.min(boardHeight - edgeClearance * 2, 180)),
    ),
  );
  const aspectRatio =
    bucket === 'short' || bucket === 'medium' ? 1 : bucket === 'long' ? 1.1 : 1.15;
  const widthHint = isCompact
    ? bucket === 'short'
      ? 80
      : bucket === 'medium'
        ? 104
        : bucket === 'long'
          ? 114
          : 124
    : bucket === 'short'
      ? 80
      : bucket === 'medium'
        ? 112
        : bucket === 'long'
          ? 124
          : 140;
  const width = Math.floor(
    clamp(
      Math.max(widthHint, height * aspectRatio),
      Math.min(minBubbleSize, boardWidth),
      Math.max(Math.min(boardWidth - edgeClearance * 2, 180), Math.min(minBubbleSize, boardWidth)),
    ),
  );

  return {
    width,
    height,
    collisionSize: Math.max(width, height),
  };
}

export function getReminderBubbleTypography(
  width: number,
  height: number,
  titleVisualLength: number,
  density: ReminderBubbleDensity = 'spacious',
): ReminderBubbleTypography {
  const isShortTitle = titleVisualLength <= 4;
  const isMediumTitle = titleVisualLength <= 12;
  const isCompact = density === 'compact';
  const titleLineCount = isShortTitle ? 1 : 2;
  const titleFontSize = isShortTitle ? 18 : isMediumTitle ? 16 : 13;
  const timeFontSize = 12;
  const baseBubblePadding = isCompact
    ? clamp(Math.min(height, width) * 0.08, 8, 10)
    : clamp(Math.min(height, width) * 0.09, 9, 12);

  return {
    titleFontSize: Math.round(titleFontSize),
    titleLineCount,
    titleLineHeight: titleFontSize + 4,
    titleMinFontScale: 1,
    titleMaxFontSizeMultiplier: MAX_BUBBLE_FONT_SCALE,
    titleAdjustsFontSizeToFit: false,
    titleEllipsizeMode: 'tail',
    timeFontSize: timeFontSize - 1,
    timeLineCount: 1,
    timeMaxFontSizeMultiplier: MAX_BUBBLE_FONT_SCALE,
    timeEllipsizeMode: 'tail',
    timeMarginTop: isCompact ? 3 : 4,
    bubblePadding: Math.round(baseBubblePadding),
  };
}
