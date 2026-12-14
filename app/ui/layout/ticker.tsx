'use client';

import { useEffect, useState } from 'react';

const pad = (n: number) => String(n).padStart(2, '0');

/** Where each section sits on the journey, for the readout. Sections not listed keep the destination above them. */
const DESTINATIONS: [string, string][] = [
  ['hero', 'Milky Way'],
  ['capabilities', 'Earth'],
  ['services', 'Mars'],
  ['work', 'Gas giant'],
  ['about', 'Circuit world'],
  ['contact', 'Gateway star'],
];

/** Bottom-left readout: the destination you are at, and a mission clock that counts since you arrived. */
export function Ticker() {
  const [seconds, setSeconds] = useState(0);
  const [dest, setDest] = useState(DESTINATIONS[0][1]);
  useEffect(() => {
    const t0 = performance.now();
    const id = window.setInterval(() => setSeconds(Math.floor((performance.now() - t0) / 1000)), 1000);
    return () => window.clearInterval(id);
  }, []);
  useEffect(() => {
    let raf = 0;
    const update = () => {
      raf = 0;
      const mid = window.scrollY + window.innerHeight * 0.5;
      let name = DESTINATIONS[0][1];
      for (const [id, label] of DESTINATIONS) {
        const el = document.getElementById(id);
        if (el && el.offsetTop <= mid) name = label;
      }
      setDest(name);
    };
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(update);
    };
    update();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
      if (raf) cancelAnimationFrame(raf);
    };
  }, []);
  const s = seconds;
  return (
    <div className="ticker" aria-hidden="true">
      <span>
        Destination <b>{dest}</b>
      </span>
      <span>
        Mission{' '}
        <b>
          T+ {pad(Math.floor(s / 3600))}:{pad(Math.floor(s / 60) % 60)}:{pad(s % 60)}
        </b>
      </span>
    </div>
  );
}
