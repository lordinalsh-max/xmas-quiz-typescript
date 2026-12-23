import { useEffect, useRef } from 'react';
import { createFlake, flakeCount, flakeOpacity, moveFlake, type Flake } from './flakes.ts';

/** Matches `.page { max-width: 44rem }` in styles.css. */
const PAGE_WIDTH_REM = 44;

/**
 * Decorative falling snow behind every page. One canvas is much cheaper than hundreds of
 * animated elements, and drawing never re-renders React. People who ask their device for
 * reduced motion get still snow instead.
 */
export function Snowfall() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext('2d');
    if (!canvas || !context) return;

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    let flakes: Flake[] = [];
    let size = { width: 0, height: 0 };
    let columnWidth = 0;
    let frame = 0;
    let lastTime: number | null = null;

    const draw = () => {
      context.clearRect(0, 0, size.width, size.height);
      context.fillStyle = '#ffffff';
      for (const flake of flakes) {
        const x = flake.x * size.width;
        // Start just above the top and end just below the bottom, so flakes never pop in or out.
        const y = flake.y * (size.height + flake.radius * 2) - flake.radius;
        context.globalAlpha = flakeOpacity(x, size.width, columnWidth);
        context.beginPath();
        context.arc(x, y, flake.radius, 0, Math.PI * 2);
        context.fill();
      }
    };

    const resize = () => {
      size = { width: canvas.clientWidth, height: canvas.clientHeight };
      // Draw at the screen's real resolution (capped, to go easy on phone batteries).
      const scale = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(size.width * scale);
      canvas.height = Math.round(size.height * scale);
      context.setTransform(scale, 0, 0, scale, 0, 0);

      const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
      columnWidth = PAGE_WIDTH_REM * rem;
      flakes = Array.from({ length: flakeCount(size) }, (_, i) => flakes[i] ?? createFlake());
      draw();
    };

    // The browser stops calling this while the tab is hidden, so it costs nothing there.
    const tick = (time: number) => {
      // Cap the step so snow doesn't jump when the tab becomes visible again.
      const seconds = lastTime === null ? 0 : Math.min((time - lastTime) / 1000, 0.1);
      lastTime = time;
      flakes = flakes.map((flake) => moveFlake(flake, seconds, size));
      draw();
      frame = requestAnimationFrame(tick);
    };

    const startOrStop = () => {
      cancelAnimationFrame(frame);
      lastTime = null;
      if (!reducedMotion.matches) frame = requestAnimationFrame(tick);
    };

    resize();
    startOrStop();
    window.addEventListener('resize', resize);
    reducedMotion.addEventListener('change', startOrStop);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', resize);
      reducedMotion.removeEventListener('change', startOrStop);
    };
  }, []);

  return <canvas ref={canvasRef} className="snowfall" aria-hidden="true" />;
}
