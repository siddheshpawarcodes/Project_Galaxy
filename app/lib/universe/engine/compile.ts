/**
 * Gradual shader compilation (Phase 0 findings F3 and F12).
 *
 * What Phase 0 measured: a cold program costs 25-140 ms on a phone and 0.1-0.7 s in Safari, a single catch-all program took
 * 2-6 s in Safari, and the phone's Chrome has no KHR_parallel_shader_compile, so compileAsync cannot hide any of it. A compile
 * cannot be split across frames, so the rules are about WHEN it may happen and HOW BIG one program may be:
 *
 *  1. Programs stay small (the budget in shaders.ts); no uber shader. One program per job.
 *  2. Compile only in a "safe window": behind the transition curtain (nothing is animating), or while the camera is at rest.
 *     Never while the camera moves or a flight is running, never while the Journey is the visible view.
 *  3. After compiling, draw the program once (clipped to one pixel), because the first draw has its own cost
 *     (pipeline creation: 53-58 ms measured on the phone) and must not land in a navigation frame either.
 *  4. A flight to a body does not start until the programs that body needs are ready (`ensure`). If one is missing, the
 *     compile happens before the camera starts to move.
 *  5. Everything is logged. `ledger` records every compile with whether it happened while moving or visible; the headless
 *     checks require zero of both after the entry curtain.
 *
 * Where `KHR_parallel_shader_compile` exists (desktop Chrome, Safari) `compileAsync` is used instead: the GPU process links
 * in parallel and the main thread is not blocked.
 */
import * as THREE from 'three';

export interface WarmJob {
  id: string;
  /** Builds a single object that uses the SAME material and the same kind of object as the real one, so the program is shared. */
  build: () => THREE.Object3D;
  /** Lazy jobs are not compiled behind the entry curtain; they wait for an idle moment or for `ensure`. */
  lazy?: boolean;
}

export interface LedgerEntry {
  id: string;
  mode: 'sync' | 'async';
  compileMs: number;
  drawMs: number;
  at: number;
  whileMoving: boolean;
  whileVisible: boolean;
}

export interface SafeContext {
  /** The camera is moving (drag, zoom or a flight). */
  moving: boolean;
  /** True when the canvas is on screen and not behind the curtain. */
  visible: boolean;
}

const nextFrame = () =>
  new Promise<void>((resolve) => {
    let done = false;
    const finish = () => { if (!done) { done = true; resolve(); } };
    requestAnimationFrame(finish);
    setTimeout(finish, 50); // background tabs do not run rAF
  });

export class CompileScheduler {
  readonly parallel: boolean;
  readonly ledger: LedgerEntry[] = [];
  private jobs = new Map<string, WarmJob>();
  private ready = new Set<string>();
  private warming = new Set<string>();
  private lastEnd = 0;
  private scene = new THREE.Scene();

  constructor(private renderer: THREE.WebGLRenderer, private camera: THREE.PerspectiveCamera) {
    this.parallel = !!renderer.extensions.has('KHR_parallel_shader_compile');
  }

  add(job: WarmJob) { this.jobs.set(job.id, job); }
  isReady(id: string) { return this.ready.has(id); }
  areReady(ids: readonly string[]) { return ids.every((id) => this.ready.has(id)); }
  pending(includeLazy = true) {
    return [...this.jobs.values()].filter((j) => !this.ready.has(j.id) && (includeLazy || !j.lazy)).map((j) => j.id);
  }

  /** Compile (and draw once) a single job. Safe to call twice; the second call returns at once. */
  async warm(id: string, ctx: SafeContext): Promise<void> {
    if (this.ready.has(id) || this.warming.has(id)) return;
    const job = this.jobs.get(id);
    if (!job) throw new Error(`CompileScheduler: unknown job "${id}"`);
    this.warming.add(id);
    const obj = job.build();
    obj.frustumCulled = false;
    this.scene.add(obj);
    const t0 = performance.now();
    if (this.parallel) await this.renderer.compileAsync(this.scene, this.camera);
    else this.renderer.compile(this.scene, this.camera);
    const t1 = performance.now();
    // One-pixel draw: the real frame redraws everything, so this is never presented.
    const size = this.renderer.getSize(new THREE.Vector2());
    const pr = this.renderer.getPixelRatio();
    this.renderer.setScissorTest(true);
    this.renderer.setScissor(0, 0, 1, 1);
    this.renderer.render(this.scene, this.camera);
    this.renderer.setScissorTest(false);
    this.renderer.setScissor(0, 0, size.x * pr, size.y * pr);
    const t2 = performance.now();
    this.scene.remove(obj);
    this.warming.delete(id);
    this.ready.add(id);
    this.lastEnd = t2;
    this.ledger.push({ id, mode: this.parallel ? 'async' : 'sync', compileMs: +(t1 - t0).toFixed(2), drawMs: +(t2 - t1).toFixed(2), at: t2, whileMoving: ctx.moving, whileVisible: ctx.visible });
  }

  /** Warm several jobs one after another, letting the page paint between them. */
  async warmAll(ids: readonly string[], ctx: SafeContext, onProgress?: (done: number, total: number) => void) {
    let n = 0;
    for (const id of ids) {
      await nextFrame();
      await this.warm(id, ctx);
      onProgress?.(++n, ids.length);
    }
  }

  /** Make sure these programs exist before something that needs them starts moving. Must be called while at rest. */
  async ensure(ids: readonly string[], ctx: SafeContext) {
    for (const id of ids) if (!this.ready.has(id)) await this.warm(id, ctx);
  }

  /**
   * Idle warm-ahead, called once per frame. Compiles at most one lazy job, and only when the camera has been at rest for a
   * while, the last frame was cheap, and the previous compile finished a moment ago. Returns true if it compiled one.
   */
  tick(ctx: SafeContext & { idleMs: number; lastFrameMs: number; now: number }): boolean {
    if (ctx.moving || ctx.idleMs < 700 || ctx.lastFrameMs > 26 || ctx.now - this.lastEnd < 500 || this.warming.size) return false;
    const next = [...this.jobs.values()].find((j) => j.lazy && !this.ready.has(j.id));
    if (!next) return false;
    void this.warm(next.id, ctx);
    return true;
  }

  /** Longest single compile+first-draw recorded after the entry curtain, in ms (what a visitor could feel). */
  get worstVisibleStallMs(): number {
    return this.ledger.filter((e) => e.whileVisible).reduce((m, e) => Math.max(m, e.compileMs + e.drawMs), 0);
  }
  get compileWhileMovingCount(): number {
    return this.ledger.filter((e) => e.whileMoving).length;
  }
}
