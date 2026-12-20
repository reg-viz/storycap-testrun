import { describe, expect, test } from 'vitest';
import { computeChunkInsets, type PinnedFact } from './pinned';

const VIEWPORT = { width: 1280, height: 720 };
const TOP = { x: 0, y: 0 };

type Anchor = 'lead' | 'trail' | 'both' | 'none';

/**
 * Builds the facts the browser side reports for a fixed element.
 * `used` holds pixel values for every inset, as the browser resolves them;
 * only `auto` says which ones the author set.
 */
const fact = ({
  top,
  height,
  left = 0,
  width = VIEWPORT.width,
  vertical = 'lead',
  horizontal = 'lead',
  typedOM = true,
  zoom = 1,
}: {
  top: number;
  height: number;
  left?: number;
  width?: number;
  vertical?: Anchor;
  horizontal?: Anchor;
  typedOM?: boolean;
  zoom?: number;
}): PinnedFact => {
  const autoOf = (anchor: Anchor) => ({
    lead: anchor === 'trail' || anchor === 'none',
    trail: anchor === 'lead' || anchor === 'none',
  });
  const v = autoOf(vertical);
  const h = autoOf(horizontal);
  return {
    index: 0,
    used: {
      top,
      bottom: VIEWPORT.height - top - height,
      left,
      right: VIEWPORT.width - left - width,
    },
    auto: typedOM
      ? { top: v.lead, bottom: v.trail, left: h.lead, right: h.trail }
      : null,
    zoom,
  };
};

describe('computeChunkInsets', () => {
  test('leaves every inset as it is on the first chunk', () => {
    expect(
      computeChunkInsets(fact({ top: 0, height: 64 }), {
        start: TOP,
        reached: { x: 0, y: 0 },
      }),
    ).toEqual({ index: 0, top: 0, bottom: null, left: 0, right: null });
  });

  test('moves a top-anchored bar up by the scroll offset, off later chunks', () => {
    const insets = computeChunkInsets(fact({ top: 0, height: 64 }), {
      start: TOP,
      reached: { x: 0, y: 720 },
    });
    expect(insets.top).toBe(-720);
    expect(insets.bottom).toBeNull();
  });

  test('keeps a bottom-anchored bar at the bottom of the first screen', () => {
    // A 100px footer at `bottom: 0` sits at 620..720 on the first screen; on
    // the chunk scrolled to 720 it belongs at -100..0, above the clip.
    const insets = computeChunkInsets(
      fact({ top: 620, height: 100, vertical: 'trail' }),
      {
        start: TOP,
        reached: { x: 0, y: 720 },
      },
    );
    expect(insets.top).toBeNull();
    expect(insets.bottom).toBe(720);
  });

  test('splits a bar across chunks when the last chunk is scrolled back', () => {
    // The browser clamps the last scroll, so a 1480px page reaches 760, not
    // 1440: the bar is placed in the coordinates of where the page landed.
    const insets = computeChunkInsets(
      fact({ top: 620, height: 100, vertical: 'trail' }),
      {
        start: TOP,
        reached: { x: 0, y: 760 },
      },
    );
    expect(insets.bottom).toBe(760);
  });

  test('moves both insets of an `inset: 0` overlay, keeping its size', () => {
    const insets = computeChunkInsets(
      fact({ top: 0, height: 720, vertical: 'both', horizontal: 'both' }),
      {
        start: TOP,
        reached: { x: 0, y: 720 },
      },
    );
    expect(insets).toEqual({
      index: 0,
      top: -720,
      bottom: 720,
      left: 0,
      right: 0,
    });
  });

  test('moves only the leading inset of an element at its static position', () => {
    const insets = computeChunkInsets(
      fact({ top: 300, height: 40, vertical: 'none', horizontal: 'none' }),
      {
        start: TOP,
        reached: { x: 0, y: 720 },
      },
    );
    expect(insets).toEqual({
      index: 0,
      top: -420,
      bottom: null,
      left: 0,
      right: null,
    });
  });

  test('moves both insets when Typed OM cannot say which are set', () => {
    const insets = computeChunkInsets(
      fact({ top: 620, height: 100, typedOM: false }),
      {
        start: TOP,
        reached: { x: 0, y: 720 },
      },
    );
    expect(insets.top).toBe(-100);
    expect(insets.bottom).toBe(720);
  });

  test('moves along the horizontal axis the same way', () => {
    const insets = computeChunkInsets(
      fact({ top: 0, height: 56, left: 1160, width: 96, horizontal: 'trail' }),
      {
        start: TOP,
        reached: { x: 1280, y: 0 },
      },
    );
    expect(insets.left).toBeNull();
    expect(insets.right).toBe(24 + 1280);
    expect(insets.top).toBe(0);
  });

  test('leaves every inset as it is on the chunk at the scrolled start', () => {
    expect(
      computeChunkInsets(fact({ top: 0, height: 64 }), {
        start: { x: 0, y: 300 },
        reached: { x: 0, y: 300 },
      }),
    ).toEqual({ index: 0, top: 0, bottom: null, left: 0, right: null });
  });

  test('moves a top bar of a scrolled page down on the chunks before the start', () => {
    // Scrolled to 300, the bar is drawn at 300..364 of the page: 300px down
    // on the first chunk.
    const insets = computeChunkInsets(fact({ top: 0, height: 64 }), {
      start: { x: 0, y: 300 },
      reached: { x: 0, y: 0 },
    });
    expect(insets.top).toBe(300);
    expect(insets.bottom).toBeNull();
  });

  test('moves by how far a chunk is past the scrolled start on both axes', () => {
    const insets = computeChunkInsets(
      fact({ top: 620, height: 100, vertical: 'trail', horizontal: 'both' }),
      { start: { x: 400, y: 300 }, reached: { x: 1280, y: 720 } },
    );
    expect(insets).toEqual({
      index: 0,
      top: null,
      bottom: 420,
      left: -880,
      right: 880,
    });
  });

  test('moves a zoomed element by the scroll offset in its own CSS px', () => {
    // Under `zoom: 0.8` on the root, a scroll of 464 viewport px is 580 of
    // the bar's own px.
    const insets = computeChunkInsets(
      fact({ top: 670, height: 50, vertical: 'trail', zoom: 0.8 }),
      { start: TOP, reached: { x: 0, y: 464 } },
    );
    expect(insets.bottom).toBe(580);
    expect(insets.top).toBeNull();
  });

  test('leaves an axis of a sticky element with neither inset set alone', () => {
    // `bottom: 0` only: a `left` written here would make it sticky sideways
    const insets = computeChunkInsets(
      {
        ...fact({
          top: 670,
          height: 50,
          vertical: 'trail',
          horizontal: 'none',
        }),
        sticky: true,
      },
      { start: TOP, reached: { x: 0, y: 464 } },
    );
    expect(insets).toEqual({
      index: 0,
      top: null,
      bottom: 464,
      left: null,
      right: null,
    });
  });
});
