'use client';

import { useCallback, useEffect, useState } from 'react';
import { Button } from '@/ui/components/button';
import './entry.css';

/**
 * Entry point of the planned Explore mode. Behind a flag for now: it renders nothing unless the page is opened with `?explore`
 * (and optionally `#explore/<body>` to deep-link). Everything else (engine, HUD, styles) is a separate lazy chunk that is only
 * fetched when the button is pressed, so the Journey's own download is unchanged.
 */
export function ExploreEntry() {
  const [enabled, setEnabled] = useState(false);
  const [busy, setBusy] = useState(false);

  const open = useCallback(async (body?: string) => {
    setBusy(true);
    try {
      const { openExplore } = await import('./controller');
      await openExplore({ body, debug: new URLSearchParams(location.search).has('debug') });
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    const flag = new URLSearchParams(location.search).has('explore');
    setEnabled(flag);
    const m = /^#explore\/?([a-z-]*)$/.exec(location.hash);
    if (flag && m) void open(m[1] || undefined);
  }, [open]);

  if (!enabled) return null;
  return (
    <div className="explore-entry">
      <Button small aria-haspopup="dialog" disabled={busy} onClick={() => void open()}>
        {busy ? 'Opening…' : 'Explore the solar system'}
      </Button>
    </div>
  );
}
