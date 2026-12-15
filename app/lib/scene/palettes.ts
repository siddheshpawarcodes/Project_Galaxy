import type { SectionId } from '../sections';

export interface Palette {
  id: SectionId;
  /** Three gas colours: dark base, mid tone, highlight. */
  a: string;
  b: string;
  c: string;
  /** Overall strength of the gas (0–1). */
  intensity: number;
  /** Strength of the faint edge-on galaxy (0–1). */
  galaxy: number;
  /** Strength of the "God's Hand" nebula (0–1). */
  nebula: number;
  /** Horizontal position of that nebula, as a fraction of the screen width. */
  nebulaX?: number;
}

/** Backdrop colours per section. Muted on purpose: it should feel like deep space, not neon. */
export const PALETTES: Palette[] = [
  // Home: the galaxy image covers the screen, so the gas behind it is not shown.
  { id: 'hero', a: '#10122a', b: '#242048', c: '#6a5c8c', intensity: 0.3, galaxy: 0, nebula: 0 },
  // Capabilities: Earth, deep blue space with a faint edge-on galaxy.
  { id: 'capabilities', a: '#08142e', b: '#12306a', c: '#4a82c0', intensity: 0.34, galaxy: 1, nebula: 0 },
  // Services: Mars, rust and amber.
  { id: 'services', a: '#1a0c08', b: '#2a140c', c: '#4a2a18', intensity: 0.3, galaxy: 0, nebula: 0 },
  { id: 'ignition', a: '#2a1208', b: '#5a2a14', c: '#c08a50', intensity: 0.34, galaxy: 0, nebula: 0, nebulaX: 0.74 },
  { id: 'liftoff', a: '#241020', b: '#4a2036', c: '#a8607a', intensity: 0.3, galaxy: 0, nebula: 0 },
  { id: 'orbit', a: '#0a1630', b: '#16305e', c: '#5a80b8', intensity: 0.3, galaxy: 0, nebula: 0 },
  { id: 'landing', a: '#2a1208', b: '#60301a', c: '#d09a5a', intensity: 0.34, galaxy: 0.6, nebula: 0.95, nebulaX: 0.22 },
  { id: 'mission', a: '#08241e', b: '#104438', c: '#4a9a80', intensity: 0.3, galaxy: 0, nebula: 0 },
  // Projects: the violet gas giant.
  { id: 'work', a: '#150c2c', b: '#2c1a54', c: '#8a5aa8', intensity: 0.34, galaxy: 0, nebula: 0 },
  // About: Jupiter, warm and dark.
  { id: 'about', a: '#1a0c08', b: '#3a1a10', c: '#8a5a30', intensity: 0.22, galaxy: 0, nebula: 0 },
  // Contact: open deep space around Uranus. No red nebula here (removed on request), just the soft violet backdrop.
  { id: 'contact', a: '#120c2a', b: '#2a1a50', c: '#8a64b8', intensity: 0.3, galaxy: 0, nebula: 0 },
];
