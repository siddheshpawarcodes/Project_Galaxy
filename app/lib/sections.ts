export type SectionId =
  | 'hero'
  | 'capabilities'
  | 'services'
  | 'ignition'
  | 'liftoff'
  | 'orbit'
  | 'landing'
  | 'mission'
  | 'work'
  | 'about'
  | 'contact';

export interface SectionConfig {
  id: SectionId;
  /** Label in the side dot navigation. Sections without one are not listed. */
  nav?: string;
}

/** Page order. Sections without a `nav` label belong to the section above them (the Services process steps). */
export const SECTIONS: SectionConfig[] = [
  { id: 'hero', nav: 'Home' },
  { id: 'capabilities', nav: 'Capabilities' },
  { id: 'services', nav: 'Services' },
  { id: 'ignition' },
  { id: 'liftoff' },
  { id: 'orbit' },
  { id: 'landing' },
  { id: 'mission' },
  { id: 'work', nav: 'Projects' },
  { id: 'about', nav: 'About' },
  { id: 'contact', nav: 'Contact' },
];

/**
 * The destinations. Each celestial body has its own timeline of keyframes, written as "where on the page" plus a pose.
 *
 *   at   "section" (its middle), "section:start" (its top reaches the top of the screen) or "section:end"
 *   pose "x,y,size,spin,light": x / y are fractions of the screen (x -1 left … 1 right, y 0 centre … 1 top),
 *        size is the planet radius relative to the screen height, light moves the sun up or down.
 *
 * Between two keys the planet glides and zooms. A tiny first key means it approaches from far away; a huge last key
 * means we fly into it and past. A body is invisible while it is tiny or huge, so nothing needs hiding by hand.
 * On a narrow phone screen a mid-sized planet is shown small at the top unless `narrow` gives another pose.
 */
export type BodyId = 'earth' | 'mars' | 'gas' | 'jupiter' | 'uranus';
export interface BodyKey {
  at: string;
  pose: string;
  narrow?: string;
}

const SPECK = (x: number, y: number) => `${x},${y},0.02,0.05,0.3`;

export const BODY_KEYS: Record<BodyId, BodyKey[]> = {
  // Capabilities: Earth rises out of the galaxy's core, then settles at the top while the cards slide past.
  earth: [
    { at: 'hero:end', pose: SPECK(-0.04, 0.28) },
    { at: 'capabilities:start', pose: '-0.5,-0.1,1.0,0.05,0.3' },
    { at: 'capabilities', pose: '0,0.8,0.26,0.05,0.3' },
    { at: 'capabilities:end', pose: '0,0.8,0.26,0.05,0.3' },
    { at: 'services:start', pose: '0,0.4,4.8,0.05,0.3' },
  ],
  // Services: Mars, with the five delivery steps (discovery → support) on its journey.
  mars: [
    { at: 'capabilities:end', pose: SPECK(0, 0.3) },
    { at: 'services', pose: '0.3,-1.5,1.4,0.05,0.3' },
    { at: 'ignition', pose: '0.62,0.08,0.8,0.06,0.3' },
    { at: 'liftoff', pose: '-0.64,-0.06,0.84,0.07,0.3' },
    { at: 'orbit', pose: '0.7,0,1.0,0.06,0.3' },
    { at: 'landing', pose: '0,-1.5,1.5,0.05,0.3' },
    { at: 'mission', pose: '-0.68,0,0.88,0.06,0.3' },
    { at: 'work:start', pose: '-0.2,0.25,4.8,0.05,0.3' },
  ],
  // Projects: a violet gas giant with rings.
  gas: [
    { at: 'mission:end', pose: SPECK(0.3, 0.1) },
    { at: 'work:start', pose: '0.55,0.0,0.7,0.05,0.3' },
    { at: 'work:end', pose: '0.5,0.95,0.34,0.05,0.3' },
    { at: 'about:start', pose: '0.2,0.6,4.8,0.05,0.3' },
  ],
  // About: Jupiter, the giant.
  jupiter: [
    { at: 'work:end', pose: SPECK(0, 0.4) },
    { at: 'about', pose: '0.62,0,0.92,0.06,0.3' },
    { at: 'contact:start', pose: '0,0.6,4.8,0.05,0.3' },
  ],
  // Contact: Uranus, the farthest world. It appears from behind Jupiter as Jupiter sweeps past, then settles beside the form.
  uranus: [
    { at: 'about:end', pose: SPECK(0.6, 0.4) },
    { at: 'contact:start', pose: '0.76,0.44,0.37,0.04,0.3', narrow: '0,0.7,0.18,0.04,0.3' },
  ],
};

/** Spread onto a `<section>` to give it its id and the data attribute navigation reads. */
export function sectionProps(id: SectionId) {
  const s = SECTIONS.find((x) => x.id === id);
  if (!s) throw new Error(`Unknown section: ${id}`);
  return { id: s.id, 'data-nav': s.nav };
}

/** Sections shown in the side dot navigation. */
export const NAV_SECTIONS = SECTIONS.filter((s): s is SectionConfig & { nav: string } => Boolean(s.nav));
