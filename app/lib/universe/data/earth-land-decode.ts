/**
 * Earth land table: decoder, rasteriser, coast distance and exact point query (Phase 2, stage 2.1b).
 *
 * PURE AND IMPORT-FREE on purpose: the source text of this file may become a Web Worker, so it must not import anything and
 * must not touch `window`, `document` or Node APIs. It never reads the table itself; pass it the base64 string exported by
 * `earth-land.ts` (`EARTH_LAND_B64`). Nothing in the site imports this file yet; it is used by `scripts/check-earth-land.mjs`.
 *
 * Data model: a set of closed rings in plate carree (longitude / latitude) coordinates, quantised to 1/qPerDeg of a degree,
 * cut at the antimeridian (lon = +-180) and closed along the pole (lat = -90 for Antarctica), exactly as Natural Earth ships
 * them. A point is land when it lies inside an odd number of rings (even-odd rule), so holes (the Caspian Sea) and islands in
 * lakes need no special handling. The planar rule is the right one because the source polygons are planar in lon/lat.
 *
 * Raster layout everywhere: row 0 is the north edge (lat +90), column 0 is the west edge (lon -180), samples at pixel centres.
 */

/** Mean Earth radius (IUGG), km. All areas and distances here use this sphere. */
export const EARTH_RADIUS_KM = 6371.0088;
/** Kilometres per degree of arc on that sphere (111.195). */
export const KM_PER_DEG = (EARTH_RADIUS_KM * Math.PI) / 180;

/** Decoded rings as flat typed arrays. Coordinates are integers: lon = x / qPerDeg, lat = y / qPerDeg. */
export interface LandRings {
  /** Quantisation steps per degree. */
  readonly qPerDeg: number;
  readonly ringCount: number;
  readonly pointCount: number;
  /** Ring r owns points [start[r], start[r + 1]). Rings are implicitly closed (the last point joins the first). Length ringCount + 1. */
  readonly start: Uint32Array;
  /** 1 for a hole (counter-clockwise, orientation kept from the source), 0 for an outer ring (clockwise). */
  readonly hole: Uint8Array;
  /** Longitude, in 1/qPerDeg degrees, -180*qPerDeg .. 180*qPerDeg. */
  readonly x: Int32Array;
  /** Latitude, in 1/qPerDeg degrees, -90*qPerDeg .. 90*qPerDeg. */
  readonly y: Int32Array;
}

// ---------------------------------------------------------------------------------------------------------------------
// Decoding
// ---------------------------------------------------------------------------------------------------------------------

const B64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

/** Base64 to bytes. Ignores whitespace and any character outside the alphabet (so line breaks and '=' padding are fine). */
export function base64ToBytes(text: string): Uint8Array {
  const lut = new Int8Array(128).fill(-1);
  for (let i = 0; i < 64; i++) lut[B64_ALPHABET.charCodeAt(i)] = i;
  const out = new Uint8Array(Math.ceil((text.length * 3) / 4) + 3);
  let acc = 0, bits = 0, n = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    const v = c < 128 ? lut[c] : -1;
    if (v < 0) continue;
    acc = (acc << 6) | v;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out[n++] = (acc >> bits) & 255;
      acc &= (1 << bits) - 1;
    }
  }
  return out.subarray(0, n);
}

/**
 * Decode the table. Format (all integers are LEB128 varints, signed ones zigzag-coded):
 *   qPerDeg, ringCount
 *   per ring: (pointCount << 1 | holeBit), then the first point as a delta from the previous ring's first point (dx, dy),
 *             then pointCount - 1 further points, each a delta from the point before (dx, dy). The closing point is implicit.
 */
export function decodeLand(base64: string): LandRings {
  const bytes = base64ToBytes(base64);
  let pos = 0;
  const uvar = (): number => {
    let r = 0, m = 1, c: number;
    do {
      if (pos >= bytes.length) throw new Error('earth-land: table is truncated');
      c = bytes[pos++];
      r += (c & 127) * m;
      m *= 128;
    } while (c & 128);
    return r;
  };
  const svar = (): number => {
    const z = uvar();
    return z % 2 === 0 ? z / 2 : -(z + 1) / 2;
  };
  const qPerDeg = uvar();
  const ringCount = uvar();
  if (qPerDeg < 1) throw new Error('earth-land: bad header');
  const cap = (bytes.length >> 1) + 2; // every point costs at least two bytes
  const x = new Int32Array(cap), y = new Int32Array(cap);
  const start = new Uint32Array(ringCount + 1), hole = new Uint8Array(ringCount);
  let n = 0, px = 0, py = 0;
  for (let r = 0; r < ringCount; r++) {
    const head = uvar();
    const count = Math.floor(head / 2);
    hole[r] = head % 2;
    start[r] = n;
    if (count < 3 || n + count > cap) throw new Error('earth-land: bad ring header');
    px += svar();
    py += svar();
    const fx = px, fy = py;
    x[n] = px;
    y[n++] = py;
    for (let k = 1; k < count; k++) {
      px += svar();
      py += svar();
      x[n] = px;
      y[n++] = py;
    }
    // The next ring's first point is a delta from this ring's FIRST point.
    px = fx;
    py = fy;
  }
  start[ringCount] = n;
  return { qPerDeg, ringCount, pointCount: n, start, hole, x: x.slice(0, n), y: y.slice(0, n) };
}

// ---------------------------------------------------------------------------------------------------------------------
// Area (used by the generator and the checks; exact for edges that are straight lines in lon/lat)
// ---------------------------------------------------------------------------------------------------------------------

/**
 * Area of the region a ring encloses on the sphere, km^2, counted positive for a counter-clockwise ring (so an outer ring,
 * which is clockwise, comes out negative). Edges are straight in lon/lat, so the integral of sin(lat) d(lon) along each edge is
 * dLon * sin(mid lat) * sinc(dLat / 2) and the ring area is R^2 * (-sum of those) (Green's theorem on the sphere).
 */
export function ringAreaKm2(land: LandRings, ring: number): number {
  const { x, y, start, qPerDeg } = land;
  const a = start[ring], b = start[ring + 1], k = Math.PI / 180 / qPerDeg;
  let s = 0;
  for (let i = a; i < b; i++) {
    const j = i + 1 < b ? i + 1 : a;
    const lat0 = y[i] * k, lat1 = y[j] * k, dLat = lat1 - lat0, h = dLat / 2;
    const sinc = Math.abs(h) < 1e-9 ? 1 : Math.sin(h) / h;
    s += (x[j] - x[i]) * k * Math.sin((lat0 + lat1) / 2) * sinc;
  }
  return -s * EARTH_RADIUS_KM * EARTH_RADIUS_KM;
}

/** Land area from the vectors alone: outer rings add, holes subtract (valid when rings do not overlap), km^2. */
export function landAreaKm2(land: LandRings): number {
  let total = 0;
  for (let r = 0; r < land.ringCount; r++) total += Math.abs(ringAreaKm2(land, r)) * (land.hole[r] ? -1 : 1);
  return total;
}

// ---------------------------------------------------------------------------------------------------------------------
// Scanline crossings (shared by the rasteriser and the point-query index)
// ---------------------------------------------------------------------------------------------------------------------

interface RowCrossings {
  /** Crossings of row j are xs[offsets[j] .. offsets[j + 1]), sorted ascending, in quantised longitude units. */
  readonly offsets: Uint32Array;
  readonly xs: Float64Array;
}

/**
 * For rows j = 0 .. rows - 1 sampled at height yq(j) = topQ - (j + 0.5) * stepQ + offY (quantised latitude units, decreasing),
 * find where every ring edge crosses the row, using the half-open rule (y0 <= yq) != (y1 <= yq) so that a vertex on the row is
 * counted exactly once. Horizontal edges never cross.
 */
function rowCrossings(land: LandRings, topQ: number, stepQ: number, rows: number, offY: number): RowCrossings {
  const { x, y, start, ringCount } = land;
  const rowY = new Float64Array(rows);
  for (let j = 0; j < rows; j++) rowY[j] = topQ - (j + 0.5) * stepQ + offY;
  const offsets = new Uint32Array(rows + 1);
  let xs = new Float64Array(0);
  for (let pass = 0; pass < 2; pass++) {
    const fill = pass === 1;
    const cursor = fill ? offsets.slice(0, rows) : null;
    if (fill) xs = new Float64Array(offsets[rows]);
    for (let r = 0; r < ringCount; r++) {
      const a = start[r], b = start[r + 1];
      for (let i = a; i < b; i++) {
        const k = i + 1 < b ? i + 1 : a;
        const y0 = y[i], y1 = y[k];
        if (y0 === y1) continue;
        const lo = y0 < y1 ? y0 : y1, hi = y0 < y1 ? y1 : y0;
        // rows with lo <= rowY < hi; rowY decreases with j. Widen by one row either side and test exactly.
        let j0 = Math.floor((topQ + offY - hi) / stepQ - 0.5) - 1;
        let j1 = Math.ceil((topQ + offY - lo) / stepQ - 0.5) + 1;
        if (j0 < 0) j0 = 0;
        if (j1 > rows - 1) j1 = rows - 1;
        const x0 = x[i], dx = x[k] - x0, dy = y1 - y0;
        for (let j = j0; j <= j1; j++) {
          const yc = rowY[j];
          if (y0 <= yc === y1 <= yc) continue;
          if (fill) xs[cursor![j]++] = x0 + ((yc - y0) * dx) / dy;
          else offsets[j + 1]++;
        }
      }
    }
    if (!fill) for (let j = 0; j < rows; j++) offsets[j + 1] += offsets[j];
  }
  for (let j = 0; j < rows; j++) {
    if (offsets[j + 1] - offsets[j] > 1) xs.subarray(offsets[j], offsets[j + 1]).sort();
  }
  return { offsets, xs };
}

// ---------------------------------------------------------------------------------------------------------------------
// Rasteriser
// ---------------------------------------------------------------------------------------------------------------------

/**
 * Equirectangular land mask, width x height, 1 = land and 0 = sea, sampled at pixel centres. Scanline fill with the even-odd
 * rule, so holes, islands in lakes, the antimeridian cut and the Antarctic pole edge all come out right. About 8 million
 * pixels per 100 ms.
 */
export function rasteriseLand(land: LandRings, width: number, height: number): Uint8Array {
  const q = land.qPerDeg;
  const stepX = (360 * q) / width, stepY = (180 * q) / height;
  const { offsets, xs } = rowCrossings(land, 90 * q, stepY, height, 0);
  const mask = new Uint8Array(width * height);
  for (let j = 0; j < height; j++) {
    const base = j * width;
    for (let k = offsets[j]; k + 1 < offsets[j + 1]; k += 2) {
      // pixel i has its centre at -180q + (i + 0.5) stepX; fill the centres in [xs[k], xs[k + 1])
      let i0 = Math.ceil((xs[k] + 180 * q) / stepX - 0.5);
      let i1 = Math.ceil((xs[k + 1] + 180 * q) / stepX - 0.5);
      if (i0 < 0) i0 = 0;
      if (i1 > width) i1 = width;
      if (i1 > i0) mask.fill(1, base + i0, base + i1);
    }
  }
  return mask;
}

// ---------------------------------------------------------------------------------------------------------------------
// Signed distance to the coast
// ---------------------------------------------------------------------------------------------------------------------

/** What `coastDistanceKm` returns for a mask with no coast at all (half the circumference of the Earth). */
export const COAST_DISTANCE_FAR_KM = Math.PI * EARTH_RADIUS_KM;

/**
 * Signed distance to the coast in km for every pixel of a land mask (positive on land, negative at sea), as a Float32Array in
 * the mask's layout.
 *
 * Two separable passes find the nearest pixel of the other class (Felzenszwalb and Huttenlocher's distance transform, with the
 * pixel size taken from the real geometry: a row at latitude phi has pixels R cos(phi) dLon wide and R dLat tall):
 *   pass 1, per row: signed horizontal offset to the nearest pixel of the other class (circular, so the antimeridian is no
 *            barrier);
 *   pass 2, per column: lower envelope over the rows, which picks the best source pixel.
 * The pair scale used in the envelope is the source row's cos(latitude), a flat-earth approximation that is off by a few percent
 * of the horizontal distance at high latitude, so the winner is only used as a candidate: the reported distance is the exact
 * great-circle distance from the pixel centre to that candidate's centre, minus half a pixel (the geometric mean of the pixel's
 * width and height; a coast between two pixels is on average half a spacing away from the nearer centre). That makes the error
 * second order: against a brute-force search of the true nearest pixel it is below 0.1 km median and a few km at the 99th
 * percentile (see scripts/check-earth-land.mjs). Against the vector coast the limit is the mask itself: half a pixel (5 km at
 * 4096 x 2048), plus islands and straits smaller than a pixel, which a mask cannot see. Use it for shallow-water tint and coast
 * blending, not for sub-pixel coast placement (that comes from the vector table, see `landAt`).
 */
export function coastDistanceKm(mask: Uint8Array, width: number, height: number): Float32Array {
  const NONE = -32768;
  const BLOCK = 32; // rows (pass 1) and columns (pass 2) handled together so that every cache line is used completely
  // Pass 1: signed offset (in pixels) to the nearest pixel of the other class in the same row, two sweeps each way around the
  // row. Results are stored column-major (index x * height + j) so that pass 2 reads each column contiguously; this alone made
  // the transform 2.3 times faster than reading columns out of a row-major array.
  const landT = new Int16Array(width * height), seaT = new Int16Array(width * height); // landT[x][j] === 0 means pixel (x, j) is land
  const sweep = (maskBase: number, want: number, dst: Int16Array, dstBase: number): void => {
    let last = -1;
    for (let t = 0; t < 2 * width; t++) {
      const i = t >= width ? t - width : t;
      if ((mask[maskBase + i] !== 0 ? 1 : 0) === want) last = t;
      if (t >= width) dst[dstBase + i] = last < 0 ? NONE : last - t; // behind us: negative
    }
    last = -1;
    for (let t = 2 * width - 1; t >= 0; t--) {
      const i = t >= width ? t - width : t;
      if ((mask[maskBase + i] !== 0 ? 1 : 0) === want) last = t;
      if (t < width && last >= 0) {
        const d = last - t; // ahead of us: positive; keep the nearer of the two directions
        const cur = dst[dstBase + i];
        if (cur === NONE || d < -cur) dst[dstBase + i] = d;
      }
    }
  };
  const rowsL = new Int16Array(BLOCK * width), rowsS = new Int16Array(BLOCK * width);
  for (let j0 = 0; j0 < height; j0 += BLOCK) {
    const nb = Math.min(BLOCK, height - j0);
    for (let b = 0; b < nb; b++) {
      sweep((j0 + b) * width, 1, rowsL, b * width);
      sweep((j0 + b) * width, 0, rowsS, b * width);
    }
    for (let x = 0; x < width; x++) {
      const o = x * height + j0;
      for (let b = 0; b < nb; b++) {
        landT[o + b] = rowsL[b * width + x];
        seaT[o + b] = rowsS[b * width + x];
      }
    }
  }
  // Per-row geometry.
  const stepV = (EARTH_RADIUS_KM * Math.PI) / height, stepLon = (2 * Math.PI) / width;
  const rowScale = new Float64Array(height), halfPx = new Float64Array(height), yKm = new Float64Array(height);
  const sinLat = new Float64Array(height), cosLat = new Float64Array(height);
  for (let j = 0; j < height; j++) {
    const lat = ((90 - ((j + 0.5) * 180) / height) * Math.PI) / 180;
    sinLat[j] = Math.sin(lat);
    cosLat[j] = Math.cos(lat);
    rowScale[j] = EARTH_RADIUS_KM * cosLat[j] * stepLon;
    halfPx[j] = 0.5 * Math.sqrt(rowScale[j] * stepV);
    yKm[j] = j * stepV;
  }
  const cosDLon = new Float64Array((width >> 1) + 2);
  for (let n = 0; n < cosDLon.length; n++) cosDLon[n] = Math.cos(n * stepLon);
  // Pass 2: per column, lower envelope of parabolas f_j + (y - y_j)^2 with f_j the squared flat distance within row j.
  const out = new Float32Array(width * height);
  const blockOut = new Float32Array(BLOCK * height);
  const f = new Float64Array(height), z = new Float64Array(height + 1), v = new Int32Array(height);
  /** Fill column `col` of blockOut for the pixels of one class; `off` is the other class's offsets and `own` is the own class's. */
  const envelope = (cb: number, off: Int16Array, own: Int16Array, targetLand: boolean, col: number): void => {
    let m = -1;
    for (let j = 0; j < height; j++) {
      const o = off[cb + j];
      if (o === NONE) {
        f[j] = Infinity;
        continue;
      }
      const dx = o * rowScale[j];
      const fj = dx * dx;
      f[j] = fj;
      if (m < 0) {
        m = 0;
        v[0] = j;
        z[0] = -Infinity;
        z[1] = Infinity;
        continue;
      }
      let s: number;
      for (;;) {
        const p = v[m];
        s = (fj + yKm[j] * yKm[j] - (f[p] + yKm[p] * yKm[p])) / (2 * (yKm[j] - yKm[p]));
        if (s <= z[m]) m--; // z[0] is -Infinity, so this stops at m = 0
        else break;
      }
      m++;
      v[m] = j;
      z[m] = s;
      z[m + 1] = Infinity;
    }
    let k = 0;
    for (let j = 0; j < height; j++) {
      if (own[cb + j] !== 0) continue; // not a pixel of the class being filled
      let km = COAST_DISTANCE_FAR_KM;
      if (m >= 0) {
        while (z[k + 1] < yKm[j]) k++;
        const p = v[k], o = off[cb + p];
        // exact great-circle distance to the winning source pixel (row p, x + o); series for arcs under ~1900 km
        const dot = sinLat[j] * sinLat[p] + cosLat[j] * cosLat[p] * cosDLon[o < 0 ? -o : o];
        const chord2 = 2 - 2 * dot;
        const c = chord2 <= 0 ? 0 : Math.sqrt(chord2);
        const arc = chord2 < 0.09 ? c * (1 + chord2 / 24) : 2 * Math.asin(Math.min(1, c / 2));
        km = Math.max(0, arc * EARTH_RADIUS_KM - halfPx[j]);
      }
      blockOut[col * height + j] = targetLand ? km : -km;
    }
  };
  for (let x0 = 0; x0 < width; x0 += BLOCK) {
    const nc = Math.min(BLOCK, width - x0);
    for (let c = 0; c < nc; c++) {
      const cb = (x0 + c) * height;
      let hasLand = false, hasSea = false;
      for (let j = 0; j < height && !(hasLand && hasSea); j++) if (landT[cb + j] === 0) hasLand = true; else hasSea = true;
      if (hasLand) envelope(cb, seaT, landT, true, c); // land pixels (landT === 0): distance to the nearest sea pixel
      if (hasSea) envelope(cb, landT, seaT, false, c); // sea pixels (seaT === 0): distance to the nearest land pixel
    }
    for (let j = 0; j < height; j++) for (let c = 0; c < nc; c++) out[j * width + x0 + c] = blockOut[c * height + j];
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------------
// Exact point query with a grid acceleration structure
// ---------------------------------------------------------------------------------------------------------------------

/** Fractional offsets (in quantised units) of the cell reference points. Vertices are integers, so no edge can pass exactly through them. */
const REF_DX = 0.3719, REF_DY = 0.2583;

export interface LandIndex {
  readonly land: LandRings;
  readonly cellDeg: number;
  readonly cols: number;
  readonly rows: number;
  /** Edges of cell c are cellEdges[cellStart[c] .. cellStart[c + 1]); an edge is identified by its first point's index. */
  readonly cellStart: Uint32Array;
  readonly cellEdges: Uint32Array;
  /** For each point, the index of the next point in its ring (the edge's far end). */
  readonly next: Uint32Array;
  /** 1 when the cell's reference point is on land. */
  readonly centreLand: Uint8Array;
}

/**
 * Build the grid index for `landAt`. The plane is cut into cellDeg-degree cells. Each cell stores the ring edges that touch it
 * and whether its reference point (the centre, nudged by a fraction of a quantum) is land. A query then only has to count how
 * many of the cell's few edges separate the reference point from the query point. 0.5 degree cells hold about 5 edges on
 * average, a few hundred in the worst fjord country.
 */
export function buildLandIndex(land: LandRings, cellDeg = 0.5): LandIndex {
  const q = land.qPerDeg, { x, y, start, ringCount, pointCount } = land;
  const cq = cellDeg * q, cols = Math.round(360 / cellDeg), rows = Math.round(180 / cellDeg);
  const next = new Uint32Array(pointCount);
  for (let r = 0; r < ringCount; r++) {
    const a = start[r], b = start[r + 1];
    for (let i = a; i < b; i++) next[i] = i + 1 < b ? i + 1 : a;
  }
  // Edge to cell lists (closed cells, so an edge lying on a cell border belongs to both neighbours). Two passes: count, fill.
  const cellStart = new Uint32Array(cols * rows + 1);
  let cellEdges = new Uint32Array(0);
  const EPS = 1e-9;
  for (let pass = 0; pass < 2; pass++) {
    const fill = pass === 1;
    const cursor = fill ? cellStart.slice(0, cols * rows) : null;
    if (fill) cellEdges = new Uint32Array(cellStart[cols * rows]);
    for (let i = 0; i < pointCount; i++) {
      const k = next[i];
      const x0 = x[i], y0 = y[i], x1 = x[k], y1 = y[k];
      if (x0 === x1 && y0 === y1) continue;
      const u0 = (x0 + 180 * q) / cq, u1 = (x1 + 180 * q) / cq; // column coordinates
      const v0 = (90 * q - y0) / cq, v1 = (90 * q - y1) / cq; // row coordinates, increasing southwards
      const uMin = Math.min(u0, u1), uMax = Math.max(u0, u1);
      let c0 = Math.ceil(uMin - EPS) - 1, c1 = Math.floor(uMax + EPS);
      if (c0 < 0) c0 = 0;
      if (c1 > cols - 1) c1 = cols - 1;
      for (let c = c0; c <= c1; c++) {
        const ua = Math.max(uMin, c), ub = Math.min(uMax, c + 1);
        let va: number, vb: number;
        if (u0 === u1) {
          va = Math.min(v0, v1);
          vb = Math.max(v0, v1);
        } else {
          const ta = (ua - u0) / (u1 - u0), tb = (ub - u0) / (u1 - u0);
          const pa = v0 + ta * (v1 - v0), pb = v0 + tb * (v1 - v0);
          va = Math.min(pa, pb);
          vb = Math.max(pa, pb);
        }
        let r0 = Math.ceil(va - EPS) - 1, r1 = Math.floor(vb + EPS);
        if (r0 < 0) r0 = 0;
        if (r1 > rows - 1) r1 = rows - 1;
        for (let r = r0; r <= r1; r++) {
          const cell = r * cols + c;
          if (fill) cellEdges[cursor![cell]++] = i;
          else cellStart[cell + 1]++;
        }
      }
    }
    if (!fill) for (let c = 0; c < cols * rows; c++) cellStart[c + 1] += cellStart[c];
  }
  // Reference point parity from one scanline per cell row (same crossing code as the rasteriser).
  const { offsets, xs } = rowCrossings(land, 90 * q, cq, rows, REF_DY);
  const centreLand = new Uint8Array(cols * rows);
  for (let r = 0; r < rows; r++) {
    let k = offsets[r];
    const end = offsets[r + 1];
    for (let c = 0; c < cols; c++) {
      const cx = -180 * q + (c + 0.5) * cq + REF_DX;
      while (k < end && xs[k] < cx) k++;
      centreLand[r * cols + c] = (k - offsets[r]) & 1;
    }
  }
  return { land, cellDeg, cols, rows, cellStart, cellEdges, next, centreLand };
}

/** Largest |lat| and |lon| offset from the poles and the seam that `landAt` samples, so queries exactly on a ring edge are well defined. */
const QUERY_MARGIN_DEG = 1e-7;

/**
 * Is this point on land? Exact for the stored (quantised, simplified) polygons: even-odd inside test via the grid index.
 * Longitude wraps; latitude is clamped to the poles (the South Pole is land, the North Pole is sea).
 */
export function landAt(index: LandIndex, latDeg: number, lonDeg: number): boolean {
  const { land, cellDeg, cols, rows, cellStart, cellEdges, next, centreLand } = index;
  const q = land.qPerDeg, { x, y } = land;
  let lon = ((((lonDeg + 180) % 360) + 360) % 360) - 180;
  if (lon < -180 + QUERY_MARGIN_DEG) lon = -180 + QUERY_MARGIN_DEG;
  if (lon > 180 - QUERY_MARGIN_DEG) lon = 180 - QUERY_MARGIN_DEG;
  const lat = latDeg < -90 + QUERY_MARGIN_DEG ? -90 + QUERY_MARGIN_DEG : latDeg > 90 - QUERY_MARGIN_DEG ? 90 - QUERY_MARGIN_DEG : latDeg;
  let c = Math.floor((lon + 180) / cellDeg), r = Math.floor((90 - lat) / cellDeg);
  if (c > cols - 1) c = cols - 1;
  if (r > rows - 1) r = rows - 1;
  const cell = r * cols + c;
  let inside = centreLand[cell] === 1;
  const px = lon * q, py = lat * q;
  const cx = -180 * q + (c + 0.5) * cellDeg * q + REF_DX, cy = 90 * q - (r + 0.5) * cellDeg * q + REF_DY;
  const rx = px - cx, ry = py - cy;
  for (let n = cellStart[cell]; n < cellStart[cell + 1]; n++) {
    const i = cellEdges[n], k = next[i];
    const ax = x[i], ay = y[i], bx = x[k], by = y[k];
    // does the segment reference point -> query point cross the edge A-B? (same-side tests with one consistent tie rule)
    const d1 = rx * (ay - cy) - ry * (ax - cx), d2 = rx * (by - cy) - ry * (bx - cx);
    if (d1 > 0 === d2 > 0) continue;
    const ex = bx - ax, ey = by - ay;
    const e1 = ex * (cy - ay) - ey * (cx - ax), e2 = ex * (py - ay) - ey * (px - ax);
    if (e1 > 0 === e2 > 0) continue;
    inside = !inside;
  }
  return inside;
}
