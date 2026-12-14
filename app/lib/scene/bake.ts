/**
 * Paints the planet maps (Earth, gas giant, circuit world) off the main thread, so the page never stalls while they
 * are made. Each map is an equirectangular RGBA image. They are generated from 3D noise sampled on the sphere, so
 * there is no seam and no squeezing at the poles.
 *
 * `bakeMain` is written to be completely self-contained (no imports, no outside references): `planets.ts` turns its
 * source text into a Web Worker. That works the same in development, production and the static export, which a
 * bundler-managed worker file did not.
 *
 * Messages out: { kind, w, h, a, b? } where a (and b) are RGBA pixel buffers (transferred, not copied).
 */
export function bakeMain() {
  /* ---------- noise ---------- */
  function h3(x: number, y: number, z: number): number {
    let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(z | 0, 1274126177);
    h = Math.imul(h ^ (h >>> 13), 1103515245);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  }
  function vnoise(x: number, y: number, z: number): number {
    const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
    let xf = x - xi, yf = y - yi, zf = z - zi;
    xf = xf * xf * (3 - 2 * xf);
    yf = yf * yf * (3 - 2 * yf);
    zf = zf * zf * (3 - 2 * zf);
    const a = h3(xi, yi, zi), b = h3(xi + 1, yi, zi), c = h3(xi, yi + 1, zi), d = h3(xi + 1, yi + 1, zi);
    const e = h3(xi, yi, zi + 1), f = h3(xi + 1, yi, zi + 1), g = h3(xi, yi + 1, zi + 1), h = h3(xi + 1, yi + 1, zi + 1);
    const x1 = a + (b - a) * xf, x2 = c + (d - c) * xf, x3 = e + (f - e) * xf, x4 = g + (h - g) * xf;
    const y1 = x1 + (x2 - x1) * yf, y2 = x3 + (x4 - x3) * yf;
    return y1 + (y2 - y1) * zf;
  }
  function fbm(x: number, y: number, z: number, oct: number): number {
    let s = 0, a = 0.5;
    for (let i = 0; i < oct; i++) {
      s += a * vnoise(x, y, z);
      x = x * 2.03 + 1.7;
      y = y * 2.03 + 9.2;
      z = z * 2.03 + 3.1;
      a *= 0.5;
    }
    return s;
  }
  const clamp = (x: number, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
  const mix = (a: number, b: number, t: number) => a + (b - a) * t;
  function sstep(a: number, b: number, x: number): number {
    const t = clamp((x - a) / (b - a));
    return t * t * (3 - 2 * t);
  }
  type RGB = [number, number, number];
  function mixc(a: RGB, b: RGB, t: number): RGB {
    return [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];
  }
  function ramp(stops: [number, RGB][], t: number): RGB {
    t = clamp(t);
    for (let i = 1; i < stops.length; i++) {
      if (t <= stops[i][0]) {
        const p0 = stops[i - 1][0], p1 = stops[i][0];
        return mixc(stops[i - 1][1], stops[i][1], (t - p0) / (p1 - p0 || 1));
      }
    }
    return stops[stops.length - 1][1];
  }

  /**
   * Calls `fn` for every texel with the matching point on the unit sphere. Row 0 is the south pole, matching how
   * three.js lays a non-flipped texture on a SphereGeometry (so the same maths works for every planet).
   */
  function eachTexel(w: number, h: number, fn: (i: number, x: number, y: number, z: number, lat: number) => void) {
    for (let j = 0; j < h; j++) {
      const lat = ((j + 0.5) / h - 0.5) * Math.PI;
      const cl = Math.cos(lat), y = Math.sin(lat);
      for (let i = 0; i < w; i++) {
        const u = (i + 0.5) / w, th = u * Math.PI * 2;
        fn((j * w + i) * 4, -Math.cos(th) * cl, y, Math.sin(th) * cl, lat);
      }
    }
  }
  const b8 = (v: number) => (clamp(v) * 255 + 0.5) | 0;

  /* ---------- Earth ---------- */
  const OCEAN_DEEP: RGB = [0.01, 0.05, 0.19], OCEAN_SHALLOW: RGB = [0.03, 0.3, 0.46];
  function earth(w: number, h: number, full: boolean) {
    const color = new Uint8Array(w * h * 4), aux = full ? new Uint8Array(w * h * 4) : null;
    eachTexel(w, h, (k, x, y, z) => {
      const wx = fbm(x * 1.4 + 4, y * 1.4, z * 1.4, 3) - 0.5;
      const e = fbm(x * 1.9 + wx * 0.9 + 11, y * 1.9 + wx * 0.9, z * 1.9 + wx * 0.9, 8);
      const sea = 0.53;
      const moist = fbm(x * 2.6 + 7, y * 2.6, z * 2.6, 4);
      const ay = Math.abs(y);
      let c: RGB;
      let ocean = 0;
      if (e < sea) {
        c = mixc(OCEAN_SHALLOW, OCEAN_DEEP, sstep(0, 0.2, sea - e));
        ocean = 1;
      } else {
        const lift = (e - sea) / 0.3;
        const dry = sstep(0.42, 0.62, 1 - moist) * (1 - sstep(0.4, 0.8, ay));
        const grass: RGB = mixc([0.12, 0.34, 0.1], [0.04, 0.2, 0.08], sstep(0.3, 0.8, moist));
        c = mixc(grass, [0.62, 0.48, 0.28], dry);
        c = mixc(c, [0.42, 0.37, 0.33], sstep(0.45, 0.85, lift));
        c = mixc(c, [0.92, 0.95, 1], sstep(0.8, 0.95, lift));
      }
      // fine grain so close-ups are not smooth: ridges and fields on land, texture on the sea floor
      const grain = fbm(x * 26 + 2, y * 26, z * 26, 3) - 0.5;
      c = [c[0] * (1 + grain * (ocean ? 0.35 : 0.7)), c[1] * (1 + grain * (ocean ? 0.35 : 0.7)), c[2] * (1 + grain * (ocean ? 0.25 : 0.7))];
      const ice = sstep(0.83, 0.9, ay + (e - 0.5) * 0.08);
      c = mixc(c, [0.93, 0.96, 1], ice);
      ocean *= 1 - ice;
      color[k] = b8(c[0]); color[k + 1] = b8(c[1]); color[k + 2] = b8(c[2]); color[k + 3] = 255;
      if (!aux) return;
      // clouds: swirled bands, thicker near the equator and mid-latitudes
      const cw = fbm(x * 2.2 + 20, y * 3.4, z * 2.2, 3) - 0.5;
      const cloud = sstep(0.5, 0.74, fbm(x * 2.6 + cw * 1.2 + 31, y * 4.6 + cw, z * 2.6 + cw * 1.2, 5)) * (0.85 + 0.15 * Math.cos(y * 5));
      // night lights: clustered on land, like cities connected by a network
      let lights = 0;
      if (e >= sea && ice < 0.5) {
        const clus = sstep(0.52, 0.72, fbm(x * 4.4 + 3, y * 4.4, z * 4.4, 4));
        const grain = fbm(x * 38, y * 38, z * 38, 2);
        lights = clus * sstep(0.5, 0.74, grain) * (1 - sstep(0.8, 0.9, ay));
      }
      aux[k] = b8(cloud); aux[k + 1] = b8(lights); aux[k + 2] = b8(ocean); aux[k + 3] = 255;
    });
    return { color, aux };
  }

  /* ---------- Gas giant (violet and rose bands) ---------- */
  const GAS: [number, RGB][] = [
    [0, [0.08, 0.05, 0.22]],
    [0.3, [0.3, 0.17, 0.55]],
    [0.58, [0.78, 0.36, 0.6]],
    [0.82, [0.97, 0.66, 0.62]],
    [1, [1, 0.88, 0.8]],
  ];
  function gas(w: number, h: number) {
    const color = new Uint8Array(w * h * 4);
    eachTexel(w, h, (k, x, y, z) => {
      const turb = fbm(x * 2.2 + 5, y * 5.5, z * 2.2, 4) - 0.5;
      const t = y * 8.5 + turb * 3.2;
      let band = 0.5 + 0.5 * Math.sin(t) + 0.28 * Math.sin(t * 2.3 + 1.1);
      band = clamp(band * 0.72 + (fbm(x * 9, y * 20, z * 9, 3) - 0.5) * 0.25 + 0.12);
      let c = ramp(GAS, band);
      // a couple of storm ovals
      const lon = Math.atan2(z, -x);
      const stormA = Math.exp(-(Math.pow((lon - 0.7) * 3.2, 2) + Math.pow((y + 0.28) * 7.5, 2)));
      const stormB = Math.exp(-(Math.pow((lon + 2.2) * 4, 2) + Math.pow((y - 0.42) * 10, 2)));
      c = mixc(c, [1, 0.93, 0.88], clamp(stormA * 0.8 + stormB * 0.55));
      c = mixc(c, [0.05, 0.03, 0.12], sstep(0.82, 1, Math.abs(y)) * 0.6);
      color[k] = b8(c[0]); color[k + 1] = b8(c[1]); color[k + 2] = b8(c[2]); color[k + 3] = 255;
    });
    return { color };
  }

  /* ---------- Circuit world: rusty crust, plus a mask of where the "cities" of circuitry are ---------- */
  const RUST: [number, RGB][] = [
    [0, [0.1, 0.04, 0.03]],
    [0.35, [0.36, 0.14, 0.07]],
    [0.62, [0.62, 0.26, 0.12]],
    [0.86, [0.8, 0.42, 0.24]],
    [1, [0.92, 0.6, 0.42]],
  ];
  function circuit(w: number, h: number) {
    const color = new Uint8Array(w * h * 4);
    eachTexel(w, h, (k, x, y, z) => {
      const f = fbm(x * 2.4 + 3, y * 2.4, z * 2.4, 5), g = fbm(x * 9 + 9, y * 9, z * 9, 3);
      const c = ramp(RUST, (f - 0.2) * 1.55 + (g - 0.5) * 0.18);
      const city = sstep(0.46, 0.6, fbm(x * 1.7 + 11, y * 1.7, z * 1.7, 4));
      color[k] = b8(c[0]); color[k + 1] = b8(c[1]); color[k + 2] = b8(c[2]); color[k + 3] = b8(city);
    });
    return { color };
  }

  /* ---------- run ---------- */
  interface Scope {
    postMessage(msg: unknown, transfer?: Transferable[]): void;
    addEventListener(type: 'message', cb: (e: MessageEvent) => void): void;
  }
  const ctx = self as unknown as Scope;
  ctx.addEventListener('message', () => {
    const e = earth(1024, 512, true);
    ctx.postMessage({ kind: 'earth', w: 1024, h: 512, a: e.color.buffer, b: e.aux!.buffer }, [e.color.buffer, e.aux!.buffer]);
    const c = circuit(1024, 512);
    ctx.postMessage({ kind: 'circuit', w: 1024, h: 512, a: c.color.buffer }, [c.color.buffer]);
    const g = gas(512, 256);
    ctx.postMessage({ kind: 'gas', w: 512, h: 256, a: g.color.buffer }, [g.color.buffer]);
    // Last, a sharper Earth surface to replace the first quick one (clouds and lights are soft anyway, so only colour).
    const hi = earth(2048, 1024, false);
    ctx.postMessage({ kind: 'earthHi', w: 2048, h: 1024, a: hi.color.buffer }, [hi.color.buffer]);
  });
}
