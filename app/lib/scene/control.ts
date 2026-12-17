/**
 * Lets a full-screen overlay (Explore) stop the Journey's render loop while it is open and start it again on exit.
 *
 * Behaviour-neutral until `pause()` is called: nothing in the Journey calls it. If `pause()` arrives before the lazily
 * loaded scene has started, the request is remembered and applied the moment the scene attaches.
 */
/** Where the most prominent planet is on screen right now (read-only; used to start and end Explore on the same pose). */
export interface JourneyPose {
  /** The Journey's own body id: earth, mars, gas (the violet ringed giant), jupiter or uranus. */
  id: string;
  /** Centre of the planet in normalised screen coordinates: x -1 left .. 1 right, y -1 bottom .. 1 top. */
  fx: number;
  fy: number;
  /** Planet radius as a fraction of half the screen height. */
  sf: number;
  alpha: number;
}

interface Handlers {
  pause: () => void;
  resume: () => void;
  pose: () => JourneyPose | null;
}

let handlers: Handlers | null = null;
let wantPaused = false;

export const journeyControl = {
  /** Called by `createSpaceScene`. Returns the function that detaches it again. */
  attach(h: Handlers): () => void {
    handlers = h;
    if (wantPaused) h.pause();
    return () => {
      if (handlers === h) handlers = null;
    };
  },
  pause() {
    wantPaused = true;
    handlers?.pause();
  },
  resume() {
    wantPaused = false;
    handlers?.resume();
  },
  /** The prominent planet's current screen pose, or null when none is clearly visible (e.g. the galaxy at the top of the page). */
  pose(): JourneyPose | null {
    return handlers ? handlers.pose() : null;
  },
  get paused() {
    return wantPaused;
  },
};
