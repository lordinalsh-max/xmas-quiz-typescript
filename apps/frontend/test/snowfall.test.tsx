import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { render } from '@testing-library/react';
import { Snowfall } from '../src/snow/Snowfall.tsx';

// jsdom has no canvas drawing or matchMedia, so stand in for both.
function stubBrowser(reducedMotion: boolean) {
  const context = {
    clearRect: jest.fn(),
    beginPath: jest.fn(),
    arc: jest.fn(),
    fill: jest.fn(),
    setTransform: jest.fn(),
  };
  jest
    .spyOn(HTMLCanvasElement.prototype, 'getContext')
    .mockReturnValue(context as unknown as CanvasRenderingContext2D);
  jest.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(900);
  jest.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(600);
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    value: () => ({
      matches: reducedMotion,
      addEventListener: jest.fn(),
      removeEventListener: jest.fn(),
    }),
  });
  return context;
}

describe('Snowfall', () => {
  let requestFrame: ReturnType<typeof jest.spyOn>;
  let cancelFrame: ReturnType<typeof jest.spyOn>;

  beforeEach(() => {
    requestFrame = jest.spyOn(window, 'requestAnimationFrame').mockReturnValue(7);
    cancelFrame = jest.spyOn(window, 'cancelAnimationFrame').mockReturnValue(undefined);
  });

  afterEach(() => {
    jest.restoreAllMocks();
    Reflect.deleteProperty(window, 'matchMedia');
  });

  it('animates, is hidden from screen readers, and stops when removed', () => {
    stubBrowser(false);
    const { container, unmount } = render(<Snowfall />);
    expect(container.querySelector('canvas')).toHaveAttribute('aria-hidden', 'true');
    expect(requestFrame).toHaveBeenCalled();
    unmount();
    expect(cancelFrame).toHaveBeenLastCalledWith(7);
  });

  it('draws still snow for people who prefer reduced motion', () => {
    const context = stubBrowser(true);
    render(<Snowfall />);
    expect(context.arc).toHaveBeenCalledTimes(60);
    expect(requestFrame).not.toHaveBeenCalled();
  });
});
