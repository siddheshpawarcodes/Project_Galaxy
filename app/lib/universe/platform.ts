/**
 * Device capability probe and quality governor for Explore.
 *
 * STATUS: provisional. The tier table below is a starting point that Phase 0's real-device measurements (see
 * docs/phase0-results.md) are meant to confirm or change. Nothing here touches the Journey.
 *
 * Principles carried over from AGENTS.md: quality only ever steps DOWN (stepping up wipes the canvas and ping-pongs),
 * and a deliberately slow idle (24 fps) must never be mistaken for a weak device.
 */

export interface Capabilities {
  webgl2: boolean;
  renderer: string;
  vendor: string;
  maxTextureSize: number;
  maxCubeMapSize: number;
  maxTextureUnits: number;
  maxFragmentUniformVectors: number;
  /** True when `highp` floats are available in fragment shaders (needed for the noise hashes). */
  highpFragment: boolean;
  extensions: {
    parallelShaderCompile: boolean;
    gpuTimer: boolean;
    colorBufferFloat: boolean;
    colorBufferHalfFloat: boolean;
    floatLinear: boolean;
    anisotropic: boolean;
  };
  devicePixelRatio: number;
  screen: { width: number; height: number };
  coarsePointer: boolean;
  hardwareConcurrency: number | null;
  /** Chromium only (rounded GB); `null` on Safari and Firefox. */
  deviceMemoryGB: number | null;
  reducedMotion: boolean;
  userAgent: string;
}

/** Reads what the browser will tell us. Pass an existing WebGL2 context, or leave it out to create (and discard) a tiny one. */
export function probeCapabilities(existing?: WebGL2RenderingContext | null): Capabilities {
  let gl = existing ?? null;
  let owned: HTMLCanvasElement | null = null;
  if (!gl) {
    owned = document.createElement('canvas');
    gl = owned.getContext('webgl2');
  }
  const nav = navigator as Navigator & { deviceMemory?: number };
  const base = {
    devicePixelRatio: window.devicePixelRatio,
    screen: { width: screen.width, height: screen.height },
    coarsePointer: matchMedia('(pointer: coarse)').matches,
    hardwareConcurrency: navigator.hardwareConcurrency ?? null,
    deviceMemoryGB: nav.deviceMemory ?? null,
    reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
    userAgent: navigator.userAgent,
  };
  if (!gl) {
    return {
      webgl2: false, renderer: 'none', vendor: 'none', maxTextureSize: 0, maxCubeMapSize: 0, maxTextureUnits: 0, maxFragmentUniformVectors: 0,
      highpFragment: false,
      extensions: { parallelShaderCompile: false, gpuTimer: false, colorBufferFloat: false, colorBufferHalfFloat: false, floatLinear: false, anisotropic: false },
      ...base,
    };
  }
  const dbg = gl.getExtension('WEBGL_debug_renderer_info');
  const hp = gl.getShaderPrecisionFormat(gl.FRAGMENT_SHADER, gl.HIGH_FLOAT);
  const caps: Capabilities = {
    webgl2: true,
    renderer: String(gl.getParameter(dbg ? dbg.UNMASKED_RENDERER_WEBGL : gl.RENDERER)),
    vendor: String(gl.getParameter(dbg ? dbg.UNMASKED_VENDOR_WEBGL : gl.VENDOR)),
    maxTextureSize: gl.getParameter(gl.MAX_TEXTURE_SIZE),
    maxCubeMapSize: gl.getParameter(gl.MAX_CUBE_MAP_TEXTURE_SIZE),
    maxTextureUnits: gl.getParameter(gl.MAX_TEXTURE_IMAGE_UNITS),
    maxFragmentUniformVectors: gl.getParameter(gl.MAX_FRAGMENT_UNIFORM_VECTORS),
    highpFragment: !!hp && hp.precision > 0,
    extensions: {
      parallelShaderCompile: !!gl.getExtension('KHR_parallel_shader_compile'),
      gpuTimer: !!gl.getExtension('EXT_disjoint_timer_query_webgl2'),
      colorBufferFloat: !!gl.getExtension('EXT_color_buffer_float'),
      colorBufferHalfFloat: !!gl.getExtension('EXT_color_buffer_half_float'),
      floatLinear: !!gl.getExtension('OES_texture_float_linear'),
      anisotropic: !!gl.getExtension('EXT_texture_filter_anisotropic'),
    },
    ...base,
  };
  if (owned) gl.getExtension('WEBGL_lose_context')?.loseContext();
  return caps;
}

export type DeviceClass = 'high' | 'mid' | 'low' | 'fallback';

/** What a device class may spend. Numbers are PROVISIONAL (see file header) and are the knobs Phase 2 will tune. */
export interface QualityTier {
  label: DeviceClass;
  /** Cap for `renderer.setPixelRatio`. */
  maxPixelRatio: number;
  /** Cube-map face size for a body's baked surface: [normal, hero close-up]. */
  bakeFace: [number, number];
  /** Noise octaves used by the bake. */
  octaves: number;
  /** Bodies allowed in the full-detail tier at once. */
  fullDetailBodies: number;
  /** Baked surfaces kept resident (LRU). */
  residentBakes: number;
  /** Asteroid-belt instances (full = 1). */
  beltScale: number;
  features: { eclipseShadows: boolean; lensFlare: boolean; ringParticles: boolean };
}

export const TIERS: Record<Exclude<DeviceClass, 'fallback'>, QualityTier> = {
  high: { label: 'high', maxPixelRatio: 2, bakeFace: [512, 1024], octaves: 8, fullDetailBodies: 2, residentBakes: 4, beltScale: 1, features: { eclipseShadows: true, lensFlare: true, ringParticles: true } },
  mid: { label: 'mid', maxPixelRatio: 1.5, bakeFace: [512, 512], octaves: 6, fullDetailBodies: 1, residentBakes: 3, beltScale: 0.5, features: { eclipseShadows: true, lensFlare: false, ringParticles: false } },
  low: { label: 'low', maxPixelRatio: 1.25, bakeFace: [256, 256], octaves: 4, fullDetailBodies: 1, residentBakes: 2, beltScale: 0.25, features: { eclipseShadows: false, lensFlare: false, ringParticles: false } },
};

/**
 * First guess at a device class from the probe alone (no benchmark): WebGL2 and highp are required; touch devices start one
 * class lower than desktops. A short warm-up measurement, when available, can only lower the class.
 */
export function classifyDevice(c: Capabilities, warmupFrameMs?: number): DeviceClass {
  if (!c.webgl2 || !c.highpFragment || c.maxCubeMapSize < 1024) return 'fallback';
  let cls: DeviceClass = c.coarsePointer ? 'mid' : 'high';
  if (c.deviceMemoryGB !== null && c.deviceMemoryGB <= 2) cls = 'low';
  if (c.hardwareConcurrency !== null && c.hardwareConcurrency <= 4 && c.coarsePointer) cls = 'low';
  if (warmupFrameMs !== undefined) {
    if (warmupFrameMs > 40 && cls !== 'low') cls = cls === 'high' ? 'mid' : 'low';
    if (warmupFrameMs > 60) cls = 'low';
  }
  return cls;
}

export type CadenceKind = 'unknown' | 'steady-60' | 'steady-30' | 'steady-120' | 'irregular';

/**
 * Looks at the spacing of animation frames. A perfectly regular ~33 ms cadence means the browser is capping the page at
 * 30 Hz (iOS Low Power Mode, battery savers), which is NOT a reason to lower image quality. Caveat, measured in Phase 0:
 * a GPU that is simply too slow on a 60 Hz screen also settles into a regular 33 ms cadence, so cadence alone cannot tell
 * the two apart; combine it with a measured GPU cost (`QualityGovernor.noteGpuCost`).
 */
export function detectCadence(intervalsMs: number[]): { kind: CadenceKind; medianMs: number; jitterMs: number } {
  if (intervalsMs.length < 20) return { kind: 'unknown', medianMs: 0, jitterMs: 0 };
  const s = [...intervalsMs].sort((a, b) => a - b);
  const median = s[Math.floor(s.length / 2)];
  const p10 = s[Math.floor(s.length * 0.1)], p90 = s[Math.floor(s.length * 0.9)];
  const jitter = p90 - p10;
  const near = (target: number) => Math.abs(median - target) < target * 0.12;
  let kind: CadenceKind = 'irregular';
  if (jitter < median * 0.25) kind = near(33.3) ? 'steady-30' : near(16.7) ? 'steady-60' : near(8.3) ? 'steady-120' : 'irregular';
  return { kind, medianMs: median, jitterMs: jitter };
}

/**
 * Steps quality DOWN when frames are consistently slow. Mirrors the Journey's rule: a settle period after start and after
 * every change, a 45-frame average, never up again, and idle (deliberately slow) frames are ignored.
 */
export class QualityGovernor {
  private order: DeviceClass[] = ['high', 'mid', 'low'];
  private acc = 0;
  private n = 0;
  private settleUntil = 0;
  private gpuCostMs: number | null = null;
  constructor(
    public cls: Exclude<DeviceClass, 'fallback'>,
    private onStepDown: (next: Exclude<DeviceClass, 'fallback'>, avgMs: number) => void,
    nowMs = performance.now(),
    private settleMs = 4000,
    private windowFrames = 45,
    private slowMs = 25,
  ) {
    this.settleUntil = nowMs + settleMs;
  }
  get tier(): QualityTier { return TIERS[this.cls]; }
  /** Optional measured GPU time per frame; if it is small, slow frames are a throttle, so do not step down. */
  noteGpuCost(ms: number) { this.gpuCostMs = ms; }
  /** Feed one frame. `idle` frames (deliberately slow) are ignored. */
  frame(dtMs: number, nowMs: number, idle = false) {
    if (idle) { this.acc = 0; this.n = 0; return; }
    if (nowMs < this.settleUntil) return;
    this.acc += dtMs; this.n++;
    if (this.n < this.windowFrames) return;
    const avg = this.acc / this.n;
    this.acc = 0; this.n = 0;
    const throttled = this.gpuCostMs !== null && this.gpuCostMs < this.slowMs * 0.4;
    if (avg > this.slowMs && !throttled) {
      const i = this.order.indexOf(this.cls);
      if (i < this.order.length - 1) {
        this.cls = this.order[i + 1] as Exclude<DeviceClass, 'fallback'>;
        this.settleUntil = nowMs + 2500;
        this.onStepDown(this.cls, avg);
      }
    }
  }
}
