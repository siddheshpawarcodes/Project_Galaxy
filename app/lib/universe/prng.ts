/**
 * Deterministic randomness for the universe. Nothing here (or anywhere in `universe/`) calls `Math.random()`:
 * the same seed always gives the same star, planet and system, on every device and every visit.
 */

/** 32-bit string hash (xmur3): turns a name or coordinates into a seed. */
export function hashString(s: string): number {
  let h = 1779033703 ^ s.length;
  for (let i = 0; i < s.length; i++) {
    h = Math.imul(h ^ s.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  h = Math.imul(h ^ (h >>> 16), 2246822507);
  h = Math.imul(h ^ (h >>> 13), 3266489909);
  return (h ^ (h >>> 16)) >>> 0;
}

/** Small, fast, good-enough generator (mulberry32). Returns a function giving numbers in [0, 1). */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface Rng {
  /** [0, 1) */
  next(): number;
  /** [min, max) */
  range(min: number, max: number): number;
  /** Integer in [min, max] (both included). */
  int(min: number, max: number): number;
  chance(p: number): boolean;
  pick<T>(items: readonly T[]): T;
  /** Standard normal (Box-Muller). */
  gauss(): number;
  /** Weighted pick: `weights[i]` is the relative chance of `items[i]`. */
  weighted<T>(items: readonly T[], weights: readonly number[]): T;
  /** An independent generator derived from this one's seed and a label, so adding a draw in one place never shifts another. */
  fork(label: string): Rng;
  readonly seed: number;
}

export function createRng(seed: number | string): Rng {
  const s = typeof seed === 'string' ? hashString(seed) : seed >>> 0;
  const next = mulberry32(s);
  const rng: Rng = {
    seed: s,
    next,
    range: (min, max) => min + (max - min) * next(),
    int: (min, max) => min + Math.floor(next() * (max - min + 1)),
    chance: (p) => next() < p,
    pick: (items) => items[Math.floor(next() * items.length)],
    gauss: () => Math.sqrt(-2 * Math.log(next() + 1e-12)) * Math.cos(6.283185307179586 * next()),
    weighted: (items, weights) => {
      let total = 0;
      for (const w of weights) total += w;
      let r = next() * total;
      for (let i = 0; i < items.length; i++) {
        r -= weights[i];
        if (r <= 0) return items[i];
      }
      return items[items.length - 1];
    },
    fork: (label) => createRng((s ^ hashString(label)) >>> 0),
  };
  return rng;
}

/** Integer lattice hash: the same (x, y, z, seed) always gives the same number in [0, 1). Used for the star-sector grid. */
export function hash3(x: number, y: number, z: number, seed = 0): number {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(z | 0, 1274126177) ^ Math.imul(seed | 0, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1103515245);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** Seed for one cell of the galaxy's sector grid. Fictional systems are generated from this, so coordinates always give the same system. */
export function sectorSeed(universeSeed: number, ix: number, iy: number, iz: number): number {
  return Math.floor(hash3(ix, iy, iz, universeSeed) * 4294967296) >>> 0;
}
