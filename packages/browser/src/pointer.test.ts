import { describe, expect, test } from 'vitest';
import { getPointer, trackPointer } from './pointer';

// happy-dom marks every dispatched event as untrusted, as a browser does for
// a script's, so a test stands in for the real mouse by setting the flag.
const trusted = <T extends Event>(event: T): T => {
  Object.defineProperty(event, 'isTrusted', { value: true });
  return event;
};

describe('trackPointer', () => {
  trackPointer(window);

  test('is not over the window before the mouse moved in it', () => {
    expect(getPointer()).toBeNull();
  });

  test('follows the mouse in the window', () => {
    window.dispatchEvent(
      trusted(new MouseEvent('mousemove', { clientX: 640, clientY: 420 })),
    );
    expect(getPointer()).toEqual({ x: 640, y: 420 });

    window.dispatchEvent(
      trusted(new MouseEvent('mousemove', { clientX: 10, clientY: 20 })),
    );
    expect(getPointer()).toEqual({ x: 10, y: 20 });
  });

  test('forgets the mouse once it leaves the window', () => {
    window.dispatchEvent(
      trusted(new MouseEvent('mousemove', { clientX: 640, clientY: 420 })),
    );
    document.documentElement.dispatchEvent(
      trusted(new MouseEvent('mouseleave')),
    );
    expect(getPointer()).toBeNull();
  });

  test('ignores the synthetic events of a play function', () => {
    window.dispatchEvent(
      trusted(new MouseEvent('mousemove', { clientX: 5, clientY: 6 })),
    );
    window.dispatchEvent(
      new MouseEvent('mousemove', { clientX: 0, clientY: 0 }),
    );
    document.documentElement.dispatchEvent(new MouseEvent('mouseleave'));
    expect(getPointer()).toEqual({ x: 5, y: 6 });
  });
});
