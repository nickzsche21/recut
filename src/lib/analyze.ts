import { ALL_FORMATS, BlobSource, Input, VideoSampleSink } from 'mediabunny';
import type { AnalysisStats, ClickMark, CursorSample, MotionSample } from './types';
import { clamp } from './util';

/**
 * Offline analysis of a finished recording.
 *
 * This deliberately does *not* run while recording. A tab that is capturing the
 * screen is, by definition, a tab the user has switched away from — and Chrome
 * throttles background timers to roughly 1 Hz and freezes requestAnimationFrame
 * outright. Any live sampling loop therefore collects almost nothing for exactly
 * the span that matters. Reading the decoded file afterwards is immune to that,
 * and gets full frames instead of whatever the throttle let through.
 */

const AW = 480;
const AH = 270;
const FPS = 15;
const DIFF = 16;
/** Furthest the pointer may travel between samples, in analysis pixels. */
const MAX_JUMP = 120;

export type AnalysisResult = {
  motion: MotionSample[];
  cursor: CursorSample[];
  clicks: ClickMark[];
  /** Fraction of frames where the pointer was actually observed. */
  cursorConfidence: number;
  stats: AnalysisStats;
};

type Cluster = { cx: number; cy: number; count: number; w: number; h: number };

/** Connected components over the changed pixels only. */
function findClusters(mask: Uint8Array, changed: Int32Array, changedLen: number): Cluster[] {
  const labels = new Int32Array(AW * AH).fill(-1);
  const clusters: Cluster[] = [];
  const stack = new Int32Array(AW * AH);

  for (let k = 0; k < changedLen; k++) {
    const seed = changed[k];
    if (labels[seed] !== -1) continue;

    const id = clusters.length;
    let sp = 0;
    stack[sp++] = seed;
    labels[seed] = id;

    let sumX = 0;
    let sumY = 0;
    let count = 0;
    let minX = AW;
    let maxX = -1;
    let minY = AH;
    let maxY = -1;

    while (sp > 0) {
      const idx = stack[--sp];
      const x = idx % AW;
      const y = (idx / AW) | 0;
      sumX += x;
      sumY += y;
      count++;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;

      if (x > 0 && mask[idx - 1] && labels[idx - 1] === -1) {
        labels[idx - 1] = id;
        stack[sp++] = idx - 1;
      }
      if (x < AW - 1 && mask[idx + 1] && labels[idx + 1] === -1) {
        labels[idx + 1] = id;
        stack[sp++] = idx + 1;
      }
      if (y > 0 && mask[idx - AW] && labels[idx - AW] === -1) {
        labels[idx - AW] = id;
        stack[sp++] = idx - AW;
      }
      if (y < AH - 1 && mask[idx + AW] && labels[idx + AW] === -1) {
        labels[idx + AW] = id;
        stack[sp++] = idx + AW;
      }
    }

    clusters.push({ cx: sumX / count, cy: sumY / count, count, w: maxX - minX + 1, h: maxY - minY + 1 });
  }

  return clusters;
}

const dist = (ax: number, ay: number, bx: number, by: number) => Math.hypot(ax - bx, ay - by);

/**
 * Picks the pointer out of the changed regions.
 *
 * Moving a mouse leaves a signature: the pointer is erased from where it was and
 * painted where it now is, producing one or two small compact blobs and nothing
 * else. The blob sitting on the previous position is the erasure; the other one
 * is the pointer.
 */
function pickCursor(clusters: Cluster[], prev: { x: number; y: number } | null) {
  const cands = clusters.filter((c) => c.count >= 3 && c.count <= 600 && Math.max(c.w, c.h) <= 44);
  if (cands.length === 0) return null;

  if (!prev) {
    // Bootstrap on the most compact candidate; the next frame disambiguates.
    const c = [...cands].sort((a, b) => a.count - b.count)[0];
    return { x: c.cx, y: c.cy };
  }

  const scored = cands
    .map((c) => ({ c, d: dist(c.cx, c.cy, prev.x, prev.y) }))
    .sort((a, b) => a.d - b.d);

  if (scored.length === 1) {
    return scored[0].d <= MAX_JUMP ? { x: scored[0].c.cx, y: scored[0].c.cy } : null;
  }

  // Two blobs with one of them on the old position: take the other.
  if (scored[0].d < 12 && scored[1].d <= MAX_JUMP) {
    return { x: scored[1].c.cx, y: scored[1].c.cy };
  }
  return scored[0].d <= MAX_JUMP ? { x: scored[0].c.cx, y: scored[0].c.cy } : null;
}

export async function analyzeRecording(
  blob: Blob,
  onProgress: (p: { progress: number; message: string }) => void,
  signal?: AbortSignal,
): Promise<AnalysisResult> {
  onProgress({ progress: 0, message: 'Opening the recording' });

  const input = new Input({ source: new BlobSource(blob), formats: ALL_FORMATS });
  const started = performance.now();
  const bail = (error: string): AnalysisResult => ({
    motion: [],
    cursor: [],
    clicks: [],
    cursorConfidence: 0,
    stats: { frames: 0, avgChangedFrac: 0, seen: 0, tooBusy: 0, ms: performance.now() - started, error },
  });

  const track = await input.getPrimaryVideoTrack();
  if (!track) return bail('The recording has no video track.');

  const duration = await input.computeDuration().catch(() => 0);
  if (!Number.isFinite(duration) || duration <= 0) {
    return bail('The recording reports no duration, so it could not be stepped through.');
  }

  const canvas = new OffscreenCanvas(AW, AH);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return bail('No offscreen canvas available for analysis.');

  const count = Math.max(2, Math.floor(duration * FPS));
  const timestamps: number[] = [];
  for (let i = 0; i < count; i++) timestamps.push(i / FPS);

  const N = AW * AH;
  const lum = new Uint8Array(N);
  let prevLum: Uint8Array | null = null;
  const mask = new Uint8Array(N);
  const changed = new Int32Array(N);

  const motion: MotionSample[] = [];
  const raw: Array<{ t: number; x: number; y: number } | null> = [];
  const clickCandidates: ClickMark[] = [];

  let prevCursor: { x: number; y: number } | null = null;
  let stationaryFor = 0;
  let lastClickT = -10;
  let i = 0;
  let fracSum = 0;
  let fracCount = 0;
  let tooBusy = 0;
  let decoded = 0;

  const sink = new VideoSampleSink(track);
  onProgress({ progress: 0.02, message: 'Reading frames' });

  for await (const sample of sink.samplesAtTimestamps(timestamps)) {
    if (signal?.aborted) throw new DOMException('Analysis cancelled', 'AbortError');
    const t = timestamps[i] ?? 0;
    i++;

    if (!sample) {
      raw.push(null);
      continue;
    }
    ctx.drawImage(sample.toCanvasImageSource(), 0, 0, AW, AH);
    sample.close();
    decoded++;

    const data = ctx.getImageData(0, 0, AW, AH).data;
    for (let p = 0, q = 0; p < N; p++, q += 4) {
      lum[p] = (data[q] * 77 + data[q + 1] * 151 + data[q + 2] * 28) >> 8;
    }

    if (!prevLum) {
      prevLum = Uint8Array.from(lum);
      motion.push({ t, x: 0.5, y: 0.5, energy: 0, spread: 1 });
      raw.push(null);
      continue;
    }

    mask.fill(0);
    let changedLen = 0;
    let weight = 0;
    let sx = 0;
    let sy = 0;
    for (let p = 0; p < N; p++) {
      const d = Math.abs(lum[p] - prevLum[p]);
      if (d < DIFF) continue;
      const w = d > 96 ? 96 : d;
      mask[p] = 1;
      changed[changedLen++] = p;
      weight += w;
      sx += (p % AW) * w;
      sy += ((p / AW) | 0) * w;
    }
    prevLum.set(lum);

    if (changedLen < 3 || weight < 1) {
      motion.push({ t, x: 0.5, y: 0.5, energy: 0, spread: 1 });
      // Nothing changed at all: the pointer is parked, so keep its last position
      // rather than dropping a hole in the track.
      raw.push(prevCursor ? { t, x: prevCursor.x, y: prevCursor.y } : null);
      stationaryFor++;
      continue;
    }

    const cx = sx / weight;
    const cy = sy / weight;
    let varSum = 0;
    for (let k = 0; k < changedLen; k++) {
      const p = changed[k];
      const w = Math.min(Math.abs(lum[p] - prevLum[p]) || 20, 96);
      const dx = ((p % AW) - cx) / AW;
      const dy = (((p / AW) | 0) - cy) / AH;
      varSum += w * (dx * dx + dy * dy);
    }
    motion.push({
      t,
      x: cx / AW,
      y: cy / AH,
      energy: clamp(weight / (N * 26), 0, 1),
      spread: clamp(Math.sqrt(varSum / weight) * 2.6, 0, 1),
    });

    // Cursor tracking only makes sense when the pointer isn't drowned out.
    const changedFrac = changedLen / N;
    fracSum += changedFrac;
    fracCount++;
    if (changedFrac < 0.06) {
      const clusters = findClusters(mask, changed, changedLen);

      // Click detection runs off the *last known* pointer position rather than
      // this frame's. Clicking repaints the control under the pointer, which
      // merges the pointer's own blob into a much larger one — so the frame a
      // click lands on is precisely the frame pointer detection tends to miss.
      const anchor = prevCursor;
      if (anchor && stationaryFor >= 2 && t - lastClickT > 0.45) {
        const nearby = clusters.find(
          (c) => c.count > 25 && Math.max(c.w, c.h) > 12 && dist(c.cx, c.cy, anchor.x, anchor.y) < 90,
        );
        if (nearby) {
          clickCandidates.push({ t, x: anchor.x / AW, y: anchor.y / AH, strength: 0.9 });
          lastClickT = t;
        }
      }

      const hit = pickCursor(clusters, prevCursor);
      if (hit) {
        const moved = prevCursor ? dist(hit.x, hit.y, prevCursor.x, prevCursor.y) : 999;
        if (moved < 5) stationaryFor++;
        else stationaryFor = 0;
        prevCursor = hit;
        raw.push({ t, x: hit.x, y: hit.y });
      } else {
        raw.push(null);
      }
    } else {
      tooBusy++;
      raw.push(null);
    }

    if (i % 15 === 0) {
      onProgress({ progress: 0.02 + 0.95 * (i / count), message: `Analysing ${Math.round((i / count) * 100)}%` });
      // Yield so the progress bar can paint.
      await new Promise((r) => setTimeout(r, 0));
    }
  }

  const seenCount = raw.filter(Boolean).length;
  const cursor = buildCursorTrack(raw, timestamps);

  onProgress({ progress: 1, message: 'Done' });
  return {
    motion,
    cursor,
    clicks: clickCandidates.slice(0, 400),
    cursorConfidence: raw.length ? seenCount / raw.length : 0,
    stats: {
      frames: decoded,
      avgChangedFrac: fracCount ? fracSum / fracCount : 0,
      seen: seenCount,
      tooBusy,
      ms: performance.now() - started,
    },
  };
}

/** Fills gaps by interpolation and normalises to 0..1 source coordinates. */
function buildCursorTrack(
  raw: Array<{ t: number; x: number; y: number } | null>,
  timestamps: number[],
): CursorSample[] {
  const out: CursorSample[] = [];
  const idxSeen: number[] = [];
  for (let i = 0; i < raw.length; i++) if (raw[i]) idxSeen.push(i);
  if (idxSeen.length < 2) return [];

  let cursorPtr = 0;
  for (let i = 0; i < raw.length; i++) {
    const t = timestamps[i] ?? 0;
    const here = raw[i];
    if (here) {
      out.push({ t, x: here.x / AW, y: here.y / AH, seen: true });
      while (cursorPtr < idxSeen.length && idxSeen[cursorPtr] <= i) cursorPtr++;
      continue;
    }
    // Interpolate between the surrounding observations.
    const after = idxSeen.find((j) => j > i);
    const beforeList = idxSeen.filter((j) => j < i);
    const before = beforeList.length ? beforeList[beforeList.length - 1] : undefined;
    if (before === undefined && after === undefined) continue;
    if (before === undefined) {
      const a = raw[after as number]!;
      out.push({ t, x: a.x / AW, y: a.y / AH, seen: false });
    } else if (after === undefined) {
      const b = raw[before]!;
      out.push({ t, x: b.x / AW, y: b.y / AH, seen: false });
    } else {
      const b = raw[before]!;
      const a = raw[after]!;
      const k = (i - before) / (after - before);
      out.push({ t, x: (b.x + (a.x - b.x) * k) / AW, y: (b.y + (a.y - b.y) * k) / AH, seen: false });
    }
  }
  return out;
}

/** Position of the pointer at a moment of source time, with optional smoothing. */
export function cursorAt(track: CursorSample[], t: number, smoothing = 0): { x: number; y: number } | null {
  if (track.length === 0) return null;
  if (t <= track[0].t) return { x: track[0].x, y: track[0].y };
  if (t >= track[track.length - 1].t) {
    const last = track[track.length - 1];
    return { x: last.x, y: last.y };
  }

  // Binary search for the bracketing pair.
  let lo = 0;
  let hi = track.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (track[mid].t <= t) lo = mid;
    else hi = mid;
  }

  const smoothWindow = Math.round(clamp(smoothing, 0, 1) * 7);
  if (smoothWindow < 1) {
    const a = track[lo];
    const b = track[hi];
    const k = (t - a.t) / Math.max(1e-6, b.t - a.t);
    return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k };
  }

  // Boxcar average over neighbouring samples — cheap and stable.
  let sx = 0;
  let sy = 0;
  let n = 0;
  for (let i = lo - smoothWindow; i <= hi + smoothWindow; i++) {
    if (i < 0 || i >= track.length) continue;
    sx += track[i].x;
    sy += track[i].y;
    n++;
  }
  return n ? { x: sx / n, y: sy / n } : null;
}
