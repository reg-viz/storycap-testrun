import React from 'react';

/**
 * Prints the frame size the story rendered at, so an image taken at another
 * size shows the mismatch.
 */
export const ViewportProbe = () => (
  <div style={{ background: 'lime', fontSize: '24px', padding: '8px' }}>
    Rendered at {window.innerWidth}x{window.innerHeight}
  </div>
);
