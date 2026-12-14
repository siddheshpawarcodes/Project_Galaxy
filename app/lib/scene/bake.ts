/**
 * Paints the planet maps (Earth, gas giant, Jupiter) off the main thread, so the page never stalls while they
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
  const OCEAN_DEEP: RGB = [0.008, 0.04, 0.17], OCEAN_MID: RGB = [0.02, 0.2, 0.4], OCEAN_SHELF: RGB = [0.1, 0.5, 0.56];
  /**
   * Colour map plus an "aux" map: R = cloud cover, G = city lights, B = open water, A = terrain height (the shader
   * turns the height into relief shading, so mountain ranges and coasts catch the light).
   */
  function earth(w: number, h: number) {
    const color = new Uint8Array(w * h * 4), aux = new Uint8Array(w * h * 4);
    eachTexel(w, h, (k, x, y, z) => {
      const wx = fbm(x * 1.4 + 4, y * 1.4, z * 1.4, 3) - 0.5;
      const e = fbm(x * 1.9 + wx * 0.9 + 11, y * 1.9 + wx * 0.9, z * 1.9 + wx * 0.9, 8);
      const sea = 0.53;
      const ay = Math.abs(y);
      const moist = fbm(x * 2.6 + 7, y * 2.6, z * 2.6, 4);
      const land = sstep(sea, sea + 0.03, e);
      const inland = sstep(sea + 0.02, sea + 0.16, e);
      // mountain ranges: ridged noise, only where a "range" mask says so, and only well inland
      const ridge = 1 - Math.abs(fbm(x * 5.5 + 40, y * 5.5, z * 5.5, 5) * 2 - 1);
      const range = sstep(0.36, 0.68, fbm(x * 2.2 + 60, y * 2.2, z * 2.2, 3));
      const hgt = clamp(land * ((e - sea) * 1.25 + ridge * ridge * 0.6 * range * inland));
      let c: RGB;
      let ocean = 0;
      if (land < 0.5) {
        const depth = sea - e;
        c = mixc(OCEAN_SHELF, OCEAN_MID, sstep(0.0, 0.07, depth));
        c = mixc(c, OCEAN_DEEP, sstep(0.07, 0.3, depth));
        ocean = 1;
      } else {
        const warm = 1 - sstep(0.35, 0.85, ay);
        const dry = sstep(0.42, 0.62, 1 - moist) * warm;
        const forest: RGB = mixc([0.06, 0.24, 0.07], [0.03, 0.15, 0.06], sstep(0.4, 0.85, moist));
        const grass: RGB = [0.26, 0.36, 0.12];
        const sand: RGB = [0.72, 0.58, 0.36];
        c = mixc(forest, grass, sstep(0.45, 0.28, moist) * 0.8);
        c = mixc(c, sand, dry);
        c = mixc(c, [0.38, 0.4, 0.3], sstep(0.62, 0.86, ay) * (1 - dry)); // tundra towards the poles
        c = mixc(c, [0.4, 0.35, 0.31], sstep(0.28, 0.55, hgt));            // bare rock above the tree line
        c = mixc(c, [0.94, 0.96, 1], sstep(0.55, 0.74, hgt + (ay - 0.4) * 0.2)); // snow on the peaks
      }
      // fine grain so close-ups are not smooth
      const grain = fbm(x * 26 + 2, y * 26, z * 26, 3) - 0.5;
      const gk = ocean ? 0.3 : 0.7;
      c = [c[0] * (1 + grain * gk), c[1] * (1 + grain * gk), c[2] * (1 + grain * gk * 0.8)];
      const ice = sstep(0.83, 0.9, ay + (e - 0.5) * 0.08);
      c = mixc(c, [0.93, 0.96, 1], ice);
      ocean *= 1 - ice;
      color[k] = b8(c[0]); color[k + 1] = b8(c[1]); color[k + 2] = b8(c[2]); color[k + 3] = 255;
      // clouds: swirled bands with fine wisps, thicker near the equator and mid-latitudes
      const cw = fbm(x * 2.2 + 20, y * 3.4, z * 2.2, 3) - 0.5;
      const body = sstep(0.5, 0.74, fbm(x * 2.6 + cw * 1.2 + 31, y * 4.6 + cw, z * 2.6 + cw * 1.2, 5));
      const wisp = sstep(0.56, 0.82, fbm(x * 8 + cw * 2 + 5, y * 17 + cw, z * 8 + cw * 2, 4));
      const cloud = clamp((body * (0.8 + 0.35 * wisp) + wisp * 0.3 * (1 - body)) * (0.85 + 0.15 * Math.cos(y * 5)));
      // night lights: clustered on land, like cities connected by a network
      let lights = 0;
      if (land > 0.5 && ice < 0.5) {
        const clus = sstep(0.52, 0.72, fbm(x * 4.4 + 3, y * 4.4, z * 4.4, 4));
        const dots = fbm(x * 38, y * 38, z * 38, 2);
        lights = clus * sstep(0.5, 0.74, dots) * (1 - sstep(0.8, 0.9, ay)) * (1 - sstep(0.3, 0.5, hgt));
      }
      aux[k] = b8(cloud); aux[k + 1] = b8(lights); aux[k + 2] = b8(ocean); aux[k + 3] = b8(hgt * (1 - ice * 0.5));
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

  /* ---------- Jupiter: belts and zones, festoons, ovals, filaments and the Great Red Spot ---------- */
  const ZONE_A: RGB = [0.9, 0.8, 0.64], ZONE_B: RGB = [0.98, 0.94, 0.86];
  const BELT_A: RGB = [0.36, 0.18, 0.1], BELT_B: RGB = [0.62, 0.36, 0.2];
  // [centre latitude°, half-width°, darkness]: the equatorial belts, the temperate belts and the greyer polar bands
  const BELTS: [number, number, number][] = [
    [15, 4.5, 0.62], [-14, 5, 0.68], [24.5, 2, 0.4], [-25.5, 2.4, 0.42], [33, 1.8, 0.46], [-35, 2.2, 0.46],
    [41, 2.6, 0.34], [-43, 2.8, 0.34], [52, 3, 0.3], [-54, 3.2, 0.3], [64, 5, 0.38], [-66, 5, 0.38],
  ];
  // lines of small vortices along belt edges: [latitude°, how many fit around the planet]
  const OVAL_LINES: [number, number][] = [[19.5, 34], [-18.5, 30], [29, 40], [-30, 36], [38, 46], [-39.5, 44], [-47, 38]];
  function jupiter(w: number, h: number) {
    const color = new Uint8Array(w * h * 4);
    eachTexel(w, h, (k, x, y, z) => {
      const lat = Math.asin(clamp(y, -1, 1));
      const lon = Math.atan2(z, -x);
      const deg = lat * 57.2958;
      // the Great Red Spot: an oval in the southern hemisphere that the bands bend around
      const dl = Math.atan2(Math.sin(lon - 2.0), Math.cos(lon - 2.0));
      const gx = (dl * Math.cos(lat)) / 0.2, gy = (lat + 0.4) / 0.092;
      const gd = gx * gx + gy * gy;
      const spot = Math.exp(-gd * 1.15);
      const bend = -gy * Math.exp(-gd * 0.2) * 5.5;                          // degrees of push around the spot
      // edges of the belts ripple and curl: waves plus turbulence, measured in degrees of latitude
      const warp = (fbm(x * 4 + 5, y * 9, z * 4, 4) - 0.5) * 5 + Math.sin(lon * 7 + deg * 0.3) * 0.9 + Math.sin(lon * 13 - deg * 0.2) * 0.45;
      const d = deg + warp + bend;
      let dark = 0;
      for (let i = 0; i < BELTS.length; i++) {
        const q = (d - BELTS[i][0]) / BELTS[i][1];
        dark += BELTS[i][2] * Math.exp(-q * q);
      }
      dark = clamp(dark * 1.3 * (0.92 + 0.3 * (fbm(x * 3 + 2, y * 16, z * 3, 3) - 0.5)));
      const streak = fbm(x * 2.5 + 9, y * 70, z * 2.5, 4) - 0.5;           // filaments stretched along the flow
      const fine = fbm(x * 9 + 1, y * 34, z * 9, 3) - 0.5;
      const zone = mixc(ZONE_A, ZONE_B, clamp(0.5 + streak * 1.5 + fine * 0.6));
      const belt = mixc(BELT_A, BELT_B, clamp(0.5 + streak * 1.7 + fine * 0.9));
      let c = mixc(zone, belt, dark);
      const eq = Math.exp(-Math.pow(deg / 6.5, 2));
      c = mixc(c, [0.97, 0.88, 0.66], eq * 0.35 * (1 - dark));              // warm, bright equatorial zone
      const edge = dark * (1 - dark) * 4;
      c = [c[0] * (1 - 0.13 * edge), c[1] * (1 - 0.17 * edge), c[2] * (1 - 0.12 * edge)];
      // dark blue-grey festoons hanging from the northern equatorial belt, and brown barges in the south
      const fest = Math.exp(-Math.pow((deg - 9.5 - warp * 0.4) / 2.2, 2)) * sstep(0.5, 0.78, fbm(x * 6 + 3, y * 18, z * 6, 3));
      c = mixc(c, [0.28, 0.27, 0.32], fest * 0.7);
      // chains of small vortices, white or brown, along the belt edges
      for (let n = 0; n < OVAL_LINES.length; n++) {
        const cells = OVAL_LINES[n][1];
        const u = ((lon + Math.PI) / (2 * Math.PI)) * cells, ci = Math.floor(u), f = u - ci;
        const r1 = h3(ci, n, 7);
        if (r1 > 0.55) {
          const dx = (f - (0.3 + 0.4 * h3(ci, n, 3))) / (0.17 + 0.1 * r1);
          const dy = (deg - OVAL_LINES[n][0] - (r1 - 0.7) * 1.4) / (0.7 + 0.8 * r1);
          const ov = Math.exp(-(dx * dx + dy * dy) * 1.3);
          c = mixc(c, h3(ci, n, 5) > 0.45 ? [0.98, 0.96, 0.92] : [0.55, 0.3, 0.18], ov * 0.85);
        }
      }
      // the spot: a pale rim, a deep red body with a darker swirl at its heart, and a calm collar around it
      const rim = Math.exp(-Math.pow(Math.sqrt(gd) - 1.4, 2) * 8);
      c = mixc(c, [0.94, 0.87, 0.75], rim * 0.6);
      const swirl = fbm(Math.atan2(gy, gx) * 1.1 + 3, Math.sqrt(gd) * 2.2, 5, 3);
      c = mixc(c, mixc([0.82, 0.36, 0.22], [0.56, 0.18, 0.12], swirl), clamp(spot * 1.3));
      c = mixc(c, [0.42, 0.37, 0.42], sstep(0.74, 0.97, Math.abs(y)) * 0.6); // greyer poles
      color[k] = b8(c[0]); color[k + 1] = b8(c[1]); color[k + 2] = b8(c[2]); color[k + 3] = 255;
    });
    return { color };
  }

  /* ---------- run ---------- */
  interface Scope {
    postMessage(msg: unknown, transfer?: Transferable[]): void;
    addEventListener(type: 'message', cb: (e: MessageEvent) => void): void;
  }
  const ctx = self as unknown as Scope;
  ctx.addEventListener('message', (m) => {
    const hiW: number = (m.data && m.data.hiW) || 2048; // width of the sharper Earth; phones ask for less
    const e = earth(1024, 512);
    ctx.postMessage({ kind: 'earth', w: 1024, h: 512, a: e.color.buffer, b: e.aux.buffer }, [e.color.buffer, e.aux.buffer]);
    const jw = hiW > 2048 ? 2048 : 1024; // Jupiter's detail map is big on desktop, smaller on phones
    const c = jupiter(jw, jw / 2);
    ctx.postMessage({ kind: 'jupiter', w: jw, h: jw / 2, a: c.color.buffer }, [c.color.buffer]);
    const g = gas(512, 256);
    ctx.postMessage({ kind: 'gas', w: 512, h: 256, a: g.color.buffer }, [g.color.buffer]);
    // Last, a much sharper Earth (colour, clouds and relief) to replace the first quick one.
    const hi = earth(hiW, hiW / 2);
    ctx.postMessage({ kind: 'earthHi', w: hiW, h: hiW / 2, a: hi.color.buffer, b: hi.aux.buffer }, [hi.color.buffer, hi.aux.buffer]);
  });
}
