import assert from 'node:assert/strict';
import { test } from 'node:test';

import { appThemes, bubbleDueColors } from '../constants/colors';
import { getReminderDueColor } from '../features/reminders/utils/reminderDueColor';
import { getWidgetLayoutPlan } from './widgetBubbleLayout';
import {
  getWidgetTheme,
  WIDGET_READING_SWEEP_STOPS,
  WIDGET_READING_SWEEP_VECTOR,
  widgetThemes,
} from './widgetColors';

const currentDate = new Date(2026, 6, 13, 9);

test('widget hero and queue reuse the shared app deadline color mapping', () => {
  assert.equal(getReminderDueColor(new Date(2026, 6, 13, 18), currentDate), bubbleDueColors.today);
  assert.equal(
    getReminderDueColor(new Date(2026, 6, 14, 10, 30), currentDate),
    bubbleDueColors.tomorrow,
  );
  assert.equal(getReminderDueColor(new Date(2026, 6, 16, 19), currentDate), bubbleDueColors.soon);
  assert.equal(getReminderDueColor(new Date(2026, 6, 17, 20), currentDate), bubbleDueColors.later);
});

test('widget themes mirror all persisted app theme accents', () => {
  for (const theme of ['sky', 'lavender', 'mint'] as const) {
    assert.equal(widgetThemes[theme].accent, appThemes[theme].accent);
    assert.equal(widgetThemes[theme].accentSoft, appThemes[theme].accentSoft);
    assert.equal(widgetThemes[theme].surfaceGradient.from.startsWith('#'), true);
    assert.equal(widgetThemes[theme].surfaceGradient.to.startsWith('#'), true);
    assert.notEqual(widgetThemes[theme].ambientPrimary, widgetThemes[theme].ambientSecondary);
  }
});

test('widget theme resolver falls back to lavender for missing or invalid persisted values', () => {
  assert.equal(getWidgetTheme('sky'), widgetThemes.sky);
  assert.equal(getWidgetTheme('mint'), widgetThemes.mint);
  assert.equal(getWidgetTheme('lavender'), widgetThemes.lavender);
  assert.equal(getWidgetTheme('unknown'), widgetThemes.lavender);
  assert.equal(getWidgetTheme(undefined), widgetThemes.lavender);
});

function parseHexChannels(hex: string) {
  const normalized = hex.replace('#', '');
  const r = Number.parseInt(normalized.slice(0, 2), 16);
  const g = Number.parseInt(normalized.slice(2, 4), 16);
  const b = Number.parseInt(normalized.slice(4, 6), 16);
  const a = normalized.length === 8 ? Number.parseInt(normalized.slice(6, 8), 16) / 255 : 1;
  return { r, g, b, a };
}

function compositeOver(fgHex: string, bgRgb: [number, number, number]): [number, number, number] {
  const fg = parseHexChannels(fgHex);
  return [
    Math.round(fg.r * fg.a + bgRgb[0] * (1 - fg.a)),
    Math.round(fg.g * fg.a + bgRgb[1] * (1 - fg.a)),
    Math.round(fg.b * fg.a + bgRgb[2] * (1 - fg.a)),
  ];
}

function rgbLuminance([r, g, b]: [number, number, number]) {
  const linear = [r, g, b].map((channel) => {
    const normalized = channel / 255;
    return normalized <= 0.04045 ? normalized / 12.92 : ((normalized + 0.055) / 1.055) ** 2.4;
  });
  return linear[0] * 0.2126 + linear[1] * 0.7152 + linear[2] * 0.0722;
}

function contrastRgb(first: [number, number, number], second: [number, number, number]) {
  const values = [rgbLuminance(first), rgbLuminance(second)].sort((a, b) => b - a);
  return (values[0] + 0.05) / (values[1] + 0.05);
}

function hexToRgb(hex: string): [number, number, number] {
  const { r, g, b } = parseHexChannels(hex);
  return [r, g, b];
}

test('sheer liquid-glass widget lets wallpaper show through edges while keeping >= 4.5:1 effective reading contrast for all themes', () => {
  const wallpapers: [number, number, number][] = [
    [255, 255, 255], // bright wallpaper
    [0, 0, 0], // dark wallpaper
    [224, 92, 96], // colorful sunset wallpaper
    [24, 58, 138], // deep cobalt wallpaper
    [24, 96, 68], // lush emerald wallpaper
  ];
  for (const theme of Object.values(widgetThemes)) {
    for (const background of [theme.surfaceGradient.from, theme.surfaceGradient.to]) {
      assert.match(background, /^#[\da-f]{8}$/i);
      const { a } = parseHexChannels(background);
      assert.ok(a >= 0.15 && a <= 0.4, `expected sheer translucent glass alpha, got ${a}`);
    }
    assert.match(theme.readingMist, /^#[\da-f]{8}$/i);
    const mistAlpha = parseHexChannels(theme.readingMist).a;
    assert.ok(
      mistAlpha >= 0.55 && mistAlpha <= 0.72,
      `expected soft reading mist, got ${mistAlpha}`,
    );

    for (const background of [theme.surfaceGradient.from, theme.surfaceGradient.to]) {
      for (const wallpaper of wallpapers) {
        const sheerEdge = compositeOver(background, wallpaper);
        const readingSurface = compositeOver(theme.readingMist, sheerEdge);
        assert.ok(
          contrastRgb(hexToRgb(theme.primaryText), readingSurface) >= 4.5,
          `primaryText contrast below 4.5 on ${background}`,
        );
        assert.ok(
          contrastRgb(hexToRgb(theme.secondaryText), readingSurface) >= 4.5,
          `secondaryText contrast below 4.5 on ${background}`,
        );
        assert.ok(
          contrastRgb(hexToRgb(theme.heroTimeText), readingSurface) >= 4.5,
          `heroTimeText contrast below 4.5 on ${background}`,
        );
        for (const buttonBg of [theme.addButtonGradient.from, theme.addButtonGradient.to]) {
          const glassButton = compositeOver(buttonBg, sheerEdge);
          assert.ok(
            contrastRgb(hexToRgb(theme.addButtonText), glassButton) >= 4.5,
            `addButtonText contrast below 4.5 on ${buttonBg}`,
          );
        }
      }
    }
  }
});

function lerp(a: number, b: number, t: number) {
  return a + (b - a) * Math.max(0, Math.min(1, t));
}

function projectOnGradient(x: number, y: number, x1: number, y1: number, x2: number, y2: number) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  return Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / (dx * dx + dy * dy)));
}

function sampleSweepFactor(t: number) {
  for (let index = 0; index < WIDGET_READING_SWEEP_STOPS.length - 1; index += 1) {
    const [t0, f0] = WIDGET_READING_SWEEP_STOPS[index];
    const [t1, f1] = WIDGET_READING_SWEEP_STOPS[index + 1];
    if (t <= t1) {
      return lerp(f0, f1, (t - t0) / (t1 - t0));
    }
  }
  return WIDGET_READING_SWEEP_STOPS[WIDGET_READING_SWEEP_STOPS.length - 1][1];
}

function compositeRgba(
  fg: { r: number; g: number; b: number; a: number },
  bg: [number, number, number],
): [number, number, number] {
  return [
    Math.round(fg.r * fg.a + bg[0] * (1 - fg.a)),
    Math.round(fg.g * fg.a + bg[1] * (1 - fg.a)),
    Math.round(fg.b * fg.a + bg[2] * (1 - fg.a)),
  ];
}

test('positional liquid-glass compositing keeps lower text, past entry, and + readable while keeping open glass sheer', () => {
  const wallpapers: [number, number, number][] = [
    [255, 255, 255],
    [0, 0, 0],
    [224, 92, 96],
    [24, 58, 138],
    [24, 96, 68],
  ];
  const { x1, y1, x2, y2 } = WIDGET_READING_SWEEP_VECTOR;
  for (const [name, theme] of Object.entries(widgetThemes)) {
    const from = parseHexChannels(theme.surfaceGradient.from);
    const to = parseHexChannels(theme.surfaceGradient.to);
    const mist = parseHexChannels(theme.readingMist);
    const sampleSurface = (x: number, y: number, wallpaper: [number, number, number]) => {
      const baseT = projectOnGradient(x, y, 0, 0, 1, 1);
      const base = {
        r: lerp(from.r, to.r, baseT),
        g: lerp(from.g, to.g, baseT),
        b: lerp(from.b, to.b, baseT),
        a: lerp(from.a, to.a, baseT),
      };
      const sweepT = projectOnGradient(x, y, x1, y1, x2, y2);
      const mistA = mist.a * sampleSweepFactor(sweepT);
      const effAlpha = 1 - (1 - base.a) * (1 - mistA);
      const rgb = compositeRgba(
        { r: mist.r, g: mist.g, b: mist.b, a: mistA },
        compositeRgba(base, wallpaper),
      );
      return { rgb, effAlpha };
    };

    const openRight = sampleSurface(0.88, 0.48, [0, 0, 0]);
    assert.ok(
      openRight.effAlpha <= 0.44,
      `${name} open-right effective alpha too opaque: ${openRight.effAlpha}`,
    );

    for (const wallpaper of wallpapers) {
      const heroBg = sampleSurface(0.35, 0.2, wallpaper).rgb;
      const lowerMidBg = sampleSurface(0.45, 0.72, wallpaper).rgb;
      const lowerTailBg = sampleSurface(0.66, 0.72, wallpaper).rgb;
      const footerBg = sampleSurface(0.22, 0.88, wallpaper).rgb;
      const plusCornerBg = sampleSurface(0.88, 0.88, wallpaper).rgb;

      assert.ok(contrastRgb(hexToRgb(theme.primaryText), heroBg) >= 4.5);
      assert.ok(contrastRgb(hexToRgb(theme.heroTimeText), heroBg) >= 4.5);
      assert.ok(contrastRgb(hexToRgb(theme.primaryText), lowerMidBg) >= 4.5);
      assert.ok(contrastRgb(hexToRgb(theme.secondaryText), lowerMidBg) >= 4.5);
      assert.ok(contrastRgb(hexToRgb(theme.primaryText), lowerTailBg) >= 4.5);
      assert.ok(contrastRgb(hexToRgb(theme.secondaryText), footerBg) >= 4.5);
      for (const buttonBg of [theme.addButtonGradient.from, theme.addButtonGradient.to]) {
        const droplet = compositeOver(buttonBg, plusCornerBg);
        assert.ok(
          contrastRgb(hexToRgb(theme.addButtonText), droplet) >= 5.0,
          `${name} bottom-right + contrast below 5.0`,
        );
      }
    }
  }
});

test('actual lower footer positions keep past text and the 28dp add bubble visible on dark wallpaper', () => {
  const darkWallpaper: [number, number, number] = [0, 0, 0];
  const sizes = [
    { width: 250, height: 180 },
    { width: 250, height: 160 },
    { width: 360, height: 320 },
    { width: 360, height: 460 },
  ];
  const { x1, y1, x2, y2 } = WIDGET_READING_SWEEP_VECTOR;

  const sampleSurface = (
    theme: (typeof widgetThemes)[keyof typeof widgetThemes],
    x: number,
    y: number,
  ) => {
    const from = parseHexChannels(theme.surfaceGradient.from);
    const to = parseHexChannels(theme.surfaceGradient.to);
    const mist = parseHexChannels(theme.readingMist);
    const baseT = projectOnGradient(x, y, 0, 0, 1, 1);
    const base = {
      r: lerp(from.r, to.r, baseT),
      g: lerp(from.g, to.g, baseT),
      b: lerp(from.b, to.b, baseT),
      a: lerp(from.a, to.a, baseT),
    };
    const sweepT = projectOnGradient(x, y, x1, y1, x2, y2);
    const mistA = mist.a * sampleSweepFactor(sweepT);
    const effAlpha = 1 - (1 - base.a) * (1 - mistA);
    const rgb = compositeRgba(
      { r: mist.r, g: mist.g, b: mist.b, a: mistA },
      compositeRgba(base, darkWallpaper),
    );
    return { rgb, effAlpha };
  };

  for (const theme of Object.values(widgetThemes)) {
    for (const { width, height } of sizes) {
      const plan = getWidgetLayoutPlan(
        [{ id: 'upcoming', title: '今夜の予定', isExpired: false }],
        width,
        height,
        new Date(2030, 4, 12, 10),
        2,
      );
      assert.ok(plan.pastSummary);

      const pastText = sampleSurface(
        theme,
        (plan.pastSummary.left + 8) / width,
        (plan.pastSummary.top + plan.pastSummary.height / 2) / height,
      );
      const pastContrast = contrastRgb(hexToRgb(theme.primaryText), pastText.rgb);
      assert.ok(
        pastContrast >= 7.5,
        `${theme.accent} past text contrast is too low at ${width}x${height}: ${pastContrast.toFixed(2)}`,
      );

      const addX = (plan.addButton.left + plan.addButton.width / 2) / width;
      const addY = (plan.addButton.top + plan.addButton.height / 2) / height;
      const surface = sampleSurface(theme, addX, addY);
      const fillFrom = parseHexChannels(theme.addButtonGradient.from);
      const fillTo = parseHexChannels(theme.addButtonGradient.to);
      const buttonFill = {
        r: lerp(fillFrom.r, fillTo.r, 0.5),
        g: lerp(fillFrom.g, fillTo.g, 0.5),
        b: lerp(fillFrom.b, fillTo.b, 0.5),
        a: lerp(fillFrom.a, fillTo.a, 0.5),
      };
      const combinedGlassOpacity = surface.effAlpha + (1 - surface.effAlpha) * buttonFill.a;
      const addTextBackground = compositeRgba(buttonFill, surface.rgb);
      assert.ok(
        combinedGlassOpacity >= 0.78,
        `${theme.accent} add bubble is too sheer at ${width}x${height}: ${combinedGlassOpacity}`,
      );
      assert.ok(contrastRgb(hexToRgb(theme.addButtonText), addTextBackground) >= 8);
    }
  }
});
