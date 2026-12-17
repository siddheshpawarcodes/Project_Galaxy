/**
 * The one clock of the universe. Simulated time is "days since J2000.0"; `speed` is simulated seconds per real second.
 * Everything that moves (orbits, spin) is a pure function of this time, so pausing, reversing or jumping is exact.
 */
import { daysFromUnixMs, unixMsFromDays } from './ephemeris';

export const SPEED_STEPS = [
  { label: 'Paused', value: 0 },
  { label: 'Real time', value: 1 },
  { label: '1 hour / s', value: 3600 },
  { label: '1 day / s', value: 86_400 },
  { label: '10 days / s', value: 864_000 },
  { label: '1 year / s', value: 31_557_600 },
] as const;

export class UniverseClock {
  tDays: number;
  speed: number = 1;

  constructor(startUnixMs: number = Date.now()) {
    this.tDays = daysFromUnixMs(startUnixMs);
  }

  advance(dtRealSeconds: number) {
    this.tDays += (dtRealSeconds * this.speed) / 86_400;
  }

  setUnixMs(ms: number) {
    this.tDays = daysFromUnixMs(ms);
  }

  /** The simulated date (UTC). */
  get date(): Date {
    return new Date(unixMsFromDays(this.tDays));
  }
}
