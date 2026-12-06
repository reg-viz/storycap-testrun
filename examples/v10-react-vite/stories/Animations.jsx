import React from 'react';

// Each box is gray in its base style, red at its `from` keyframe and green at
// its `to` keyframe, so the screenshot shows which state was captured.
const css = `
  @keyframes storycap-color { from { background: #e11 } to { background: #1a1 } }
  @keyframes storycap-spin { to { transform: rotate(360deg) } }
  .storycap-row { display: flex; gap: 8px; align-items: center; margin: 8px; font: 16px sans-serif }
  .storycap-box { width: 160px; height: 32px; background: #888 }
  .storycap-spinner { width: 32px; height: 32px; background: linear-gradient(90deg, #11e 50%, #e81 50%) }
`;

export const Animations = ({ rows }) => (
  <div>
    <style>{css}</style>
    {rows.map(({ label, animation, spinner }) => (
      <div key={label} className="storycap-row">
        <div
          className={spinner ? 'storycap-spinner' : 'storycap-box'}
          style={{ animation }}
        />
        <span>
          {label}: <code>{animation}</code>
        </span>
      </div>
    ))}
  </div>
);
