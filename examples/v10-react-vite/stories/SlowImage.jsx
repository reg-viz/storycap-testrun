import React, { useEffect, useState } from 'react';

const src = (id) => `/__slow-image.svg?delay=1500&id=${id}`;

/**
 * An image whose response takes 1.5 s, rendered at once
 */
export const SlowImage = () => (
  <img alt="Slow" width={300} height={200} src={src('initial')} />
);

/**
 * An image whose response takes 1.5 s, rendered 300 ms after the first render
 */
export const LateSlowImage = () => {
  const [show, setShow] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setShow(true), 300);
    return () => clearTimeout(timer);
  }, []);
  return show ? (
    <img alt="Slow" width={300} height={200} src={src('late')} />
  ) : (
    <p>Loading…</p>
  );
};
