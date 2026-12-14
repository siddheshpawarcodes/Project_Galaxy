'use client';

import { useEffect, useRef } from 'react';
import './space.css';

/**
 * The fixed 3D backdrop (galaxy, planets, nebula, asteroids, comets). Three.js is loaded on demand, after the page has
 * rendered. If WebGL is unavailable we add `nogl` to <body>, which shows the plain galaxy picture instead.
 */
export function SpaceCanvas() {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    let cancelled = false;
    let dispose: (() => void) | undefined;
    const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

    import('@/lib/scene')
      .then(({ createSpaceScene }) => {
        if (cancelled) return;
        dispose = createSpaceScene(canvas, { reducedMotion });
      })
      .catch((err) => {
        console.warn('3D backdrop unavailable, using the fallback.', err);
        document.body.classList.add('nogl');
      });

    return () => {
      cancelled = true;
      dispose?.();
    };
  }, []);

  return (
    <>
      <canvas id="scene" ref={ref} aria-hidden="true" />
      <div className="fallback-mars" aria-hidden="true" style={{ backgroundImage: `url(${process.env.NEXT_PUBLIC_BASE_PATH ?? ''}/textures/galaxy.jpg)` }} />
    </>
  );
}
