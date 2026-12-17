import { ATMOSPHERE_GLSL } from './atmosphere';
import { CRATERS_GLSL } from './craters';
import { CUBE_GLSL } from './cube';
import { LIGHTING_GLSL } from './lighting';
import { NOISE_GLSL } from './noise';
import { RINGS_GLSL } from './rings';
import { SHADOWS_GLSL } from './shadows';

export { ATMOSPHERE_GLSL, CRATERS_GLSL, CUBE_GLSL, LIGHTING_GLSL, NOISE_GLSL, RINGS_GLSL, SHADOWS_GLSL };

/** Join chunks into one shader body. Order matters: NOISE_GLSL first, CRATERS_GLSL after it. */
export const glsl = (...chunks: string[]): string => chunks.join('\n');

/** Every chunk in dependency order: the Phase 0 bench compiles this whole library on each device. */
export const ALL_CHUNKS = glsl(NOISE_GLSL, CRATERS_GLSL, CUBE_GLSL, LIGHTING_GLSL, ATMOSPHERE_GLSL, SHADOWS_GLSL, RINGS_GLSL);
