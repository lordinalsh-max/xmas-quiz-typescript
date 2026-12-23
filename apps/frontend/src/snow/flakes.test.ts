import { describe, expect, it } from '@jest/globals';
import {
  createFlake,
  flakeCount,
  flakeOpacity,
  MARGIN_OPACITY,
  moveFlake,
  TEXT_OPACITY,
} from './flakes.ts';

const screen = { width: 1000, height: 500 };

describe('flakeCount', () => {
  it('scales with the screen, up to a limit', () => {
    expect(flakeCount({ width: 300, height: 600 })).toBe(20);
    expect(flakeCount({ width: 4000, height: 3000 })).toBe(200);
    expect(flakeCount({ width: 0, height: 0 })).toBe(0);
  });
});

describe('moveFlake', () => {
  const flake = { x: 0.5, y: 0.2, radius: 2, speed: 50, phase: 0 };

  it('falls at its own speed', () => {
    expect(moveFlake(flake, 1, screen).y).toBeCloseTo(0.3);
  });

  it('comes back at the top after leaving the bottom', () => {
    expect(moveFlake({ ...flake, y: 0.95 }, 1, screen).y).toBeCloseTo(0.05);
  });

  it('comes back at the right after swaying off the left', () => {
    const swayingLeft = { ...flake, x: 0, phase: Math.PI };
    expect(moveFlake(swayingLeft, 0.5, screen).x).toBeGreaterThan(0.9);
  });
});

describe('createFlake', () => {
  it('makes closer flakes bigger and faster', () => {
    const far = createFlake(() => 0);
    const near = createFlake(() => 0.99);
    expect(near.radius).toBeGreaterThan(far.radius);
    expect(near.speed).toBeGreaterThan(far.speed);
  });
});

describe('flakeOpacity', () => {
  it('is faint over the text column and bright in the margins', () => {
    expect(flakeOpacity(1000, 2000, 880)).toBe(TEXT_OPACITY);
    expect(flakeOpacity(570, 2000, 880)).toBe(TEXT_OPACITY);
    expect(flakeOpacity(50, 2000, 880)).toBeCloseTo(MARGIN_OPACITY);
  });

  it('is faint everywhere on a phone, where text fills the screen', () => {
    expect(flakeOpacity(0, 390, 880)).toBe(TEXT_OPACITY);
    expect(flakeOpacity(390, 390, 880)).toBe(TEXT_OPACITY);
  });

  it('keeps text readable (WCAG AA) with a flake directly behind it', () => {
    // Colours from styles.css, and the contrast formula from the WCAG definition.
    const luminance = (rgb: readonly number[]) => {
      const [r = 0, g = 0, b = 0] = rgb.map((channel) => {
        const c = channel / 255;
        return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const background = [0x0b, 0x3d, 0x2e];
    const underFlake = background.map((c) => c + (255 - c) * TEXT_OPACITY);
    const textColours = {
      fg: [0xff, 0xff, 0xff],
      muted: [0xd7, 0xea, 0xdf],
      accent: [0xff, 0xd1, 0x66],
    };
    for (const colour of Object.values(textColours)) {
      const contrast = (luminance(colour) + 0.05) / (luminance(underFlake) + 0.05);
      expect(contrast).toBeGreaterThanOrEqual(4.5);
    }
  });
});
