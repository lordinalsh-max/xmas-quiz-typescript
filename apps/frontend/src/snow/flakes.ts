/**
 * The snow itself, as plain data and pure functions (no DOM), so it can be unit tested.
 * `Snowfall.tsx` does the drawing.
 */

/** `readonly` fields are like a frozen dataclass in Python: moving a flake makes a new one. */
export interface Flake {
  /** Position as a fraction (0–1) of the screen, so resizing the window needs no maths. */
  readonly x: number;
  readonly y: number;
  /** Radius in CSS pixels. Bigger flakes look closer, so they also fall faster. */
  readonly radius: number;
  /** Fall speed in pixels per second. */
  readonly speed: number;
  /** Where this flake is in its side-to-side sway, in radians. */
  readonly phase: number;
}

export interface Size {
  readonly width: number;
  readonly height: number;
}

/**
 * Brightest a flake may be behind text. At 0.2, white and gold text on the pine background
 * stay above the 4.5:1 WCAG AA contrast ratio even with a flake directly underneath.
 */
export const TEXT_OPACITY = 0.2;
/** Brightness in the empty margins either side of the page. */
export const MARGIN_OPACITY = 0.75;

const FADE_PX = 80;
const SWAY_PX_PER_SECOND = 12;
const PIXELS_PER_FLAKE = 9000;
const MAX_FLAKES = 200;

export function flakeCount({ width, height }: Size): number {
  return Math.min(MAX_FLAKES, Math.round((width * height) / PIXELS_PER_FLAKE));
}

/** `random` is a parameter so tests can pass a predictable one. */
export function createFlake(random: () => number = Math.random): Flake {
  const closeness = random();
  return {
    x: random(),
    y: random(),
    radius: 1 + closeness * 2.5,
    speed: 20 + closeness * 40,
    phase: random() * Math.PI * 2,
  };
}

/** Wraps into 0–1, so a flake leaving one edge comes back at the opposite one. */
function wrap(value: number): number {
  return ((value % 1) + 1) % 1;
}

export function moveFlake(flake: Flake, seconds: number, { width, height }: Size): Flake {
  const phase = flake.phase + seconds;
  return {
    ...flake,
    phase,
    x: wrap(flake.x + (Math.sin(phase) * SWAY_PX_PER_SECOND * seconds) / width),
    y: wrap(flake.y + (flake.speed * seconds) / height),
  };
}

/** Faint over the centred text column, fading up to bright in the margins. */
export function flakeOpacity(xPx: number, screenWidth: number, columnWidth: number): number {
  const outsideColumn = Math.abs(xPx - screenWidth / 2) - columnWidth / 2;
  const fade = Math.min(1, Math.max(0, outsideColumn / FADE_PX));
  return TEXT_OPACITY + (MARGIN_OPACITY - TEXT_OPACITY) * fade;
}
