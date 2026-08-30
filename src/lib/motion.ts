import type { ClickMark, MotionSample, ZoomEvent } from './types';
import { clamp, uid } from './util';

export type AutoZoomOptions = {
  /** 0..1 — how eagerly zooms are created. */
  sensitivity: number;
  /** Upper bound on magnification. */
  maxScale: number;
  /** Shortest run of focused activity that earns a zoom, in seconds. */
  minHold: number;
  /** Never produce more than this many zooms. */
  maxEvents: number;
};

export const defaultAutoZoom: AutoZoomOptions = {
  sensitivity: 0.55,
  maxScale: 2.4,
  minHold: 1.1,
  maxEvents: 40,
};

/** Linear-interpolated quantile over a pre-sorted array. */
function quantile(sorted: number[], q: number): number {
  if (sorted.length === 0) return 0;
  const i = clamp(q, 0, 1) * (sorted.length - 1);
  const lo = Math.floor(i);
  const hi = Math.ceil(i);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (i - lo);
}

const median = (xs: number[]) => {
  if (xs.length === 0) return 0.5;
  const a = [...xs].sort((p, q) => p - q);
  return a[a.length >> 1];
};

/** Exponential moving average over the focal point, so zooms glide instead of twitching. */
function smoothSamples(samples: MotionSample[], alpha = 0.22): MotionSample[] {
  const out: MotionSample[] = [];
  let x = samples[0]?.x ?? 0.5;
  let y = samples[0]?.y ?? 0.5;
  let e = 0;
  let s = 1;
  for (const m of samples) {
    // Only chase the centroid when there is real activity, otherwise idle noise
    // drags the focus toward the middle of the screen.
    const a = m.energy > 0.002 ? alpha : alpha * 0.15;
    x += (m.x - x) * a;
    y += (m.y - y) * a;
    e += (m.energy - e) * 0.35;
    s += (m.spread - s) * 0.3;
    out.push({ t: m.t, x, y, energy: e, spread: s });
  }
  return out;
}

type Gates = { energy: number; spread: number };

function findRuns(sm: MotionSample[], gates: Gates, minHold: number) {
  type Run = { i0: number; i1: number };
  const runs: Run[] = [];
  let open: Run | null = null;

  for (let i = 0; i < sm.length; i++) {
    const m = sm[i];
    const focused = m.energy > gates.energy && m.spread < gates.spread;
    if (focused) {
      if (!open) open = { i0: i, i1: i };
      else open.i1 = i;
    } else if (open) {
      runs.push(open);
      open = null;
    }
  }
  if (open) runs.push(open);

  // Bridge short gaps so a brief pause mid-task doesn't split one zoom in two.
  const merged: Run[] = [];
  for (const r of runs) {
    const last = merged[merged.length - 1];
    if (last && sm[r.i0].t - sm[last.i1].t < 0.9) last.i1 = r.i1;
    else merged.push({ ...r });
  }

  return merged.filter((r) => sm[r.i1].t - sm[r.i0].t >= minHold);
}

/**
 * Turns a stream of motion readings into zoom events.
 *
 * A zoom is earned when activity stays energetic *and* spatially concentrated
 * for long enough — that pattern means the user is working in one spot, which
 * is exactly what a viewer wants magnified. Broad activity (scrolling, window
 * switching, video playback) stays wide.
 *
 * The thresholds are derived from each recording's own distribution rather than
 * fixed constants. Absolute gates cannot work here: typing in an editor moves a
 * few hundred pixels while a dashboard repaints thousands, and any constant that
 * suits one silently detects nothing in the other.
 */
export function buildAutoZooms(
  samples: MotionSample[],
  duration: number,
  opts: AutoZoomOptions = defaultAutoZoom,
): { zooms: ZoomEvent[]; clicks: ClickMark[] } {
  if (samples.length < 8) return { zooms: [], clicks: [] };

  const sm = smoothSamples(samples);
  const sens = clamp(opts.sensitivity, 0, 1);

  // Separate "something happened" from "the screen was idle". Idle samples sit
  // near zero, so the floor is a fraction of the take's typical activity — not a
  // percentile of it, which on a real recording lands above ordinary typing and
  // throws away the very samples we are looking for.
  const allEnergy = sm.map((s) => s.energy).sort((a, b) => a - b);
  const floor = Math.max(0.0008, quantile(allEnergy, 0.55) * 0.25);
  const active = sm.filter((s) => s.energy > floor);
  if (active.length < 8) return { zooms: [], clicks: [] };

  const actEnergy = active.map((s) => s.energy).sort((a, b) => a - b);
  const actSpread = active.map((s) => s.spread).sort((a, b) => a - b);

  // Energy only has to clear the idle floor. Spread does the discriminating:
  // scrolling and typing can carry similar energy, but only one is localised.
  const gatesAt = (relax: number): Gates => ({
    energy: Math.max(floor, quantile(actEnergy, clamp(0.3 - sens * 0.25 - relax, 0, 1))),
    // The headroom absorbs frame-to-frame jitter; the cap is what stops a take
    // with no concentrated activity at all (a video playing, a full-window
    // repaint) from having the gate stretched until everything qualifies.
    spread: Math.min(0.62, quantile(actSpread, clamp(0.4 + sens * 0.4 + relax, 0, 1)) * 1.25),
  });

  // Relax progressively rather than returning nothing on a quiet recording.
  let gates = gatesAt(0);
  let runs = findRuns(sm, gates, opts.minHold);
  for (const relax of [0.12, 0.26]) {
    if (runs.length > 0) break;
    gates = gatesAt(relax);
    runs = findRuns(sm, gates, opts.minHold);
  }

  const zooms: ZoomEvent[] = [];
  for (const r of runs) {
    const t0 = sm[r.i0].t;
    const t1 = sm[r.i1].t;
    const slice = sm.slice(r.i0, r.i1 + 1);
    const x = median(slice.map((s) => s.x));
    const y = median(slice.map((s) => s.y));
    const spread = median(slice.map((s) => s.spread));

    // `spread` is already normalised by construction (RMS distance from the
    // centroid, scaled), so magnification can map from it directly: a pinpoint
    // edit reads ~0.1 and a broad one ~0.6.
    const scale = clamp(1 + (0.55 - spread) * 3, 1.25, opts.maxScale);
    const ramp = clamp((t1 - t0) * 0.28, 0.35, 0.75);

    zooms.push({
      id: uid(),
      start: clamp(t0 - 0.3, 0, duration),
      end: clamp(t1 + 0.4, 0, duration),
      x: clamp(x, 0.12, 0.88),
      y: clamp(y, 0.12, 0.88),
      scale,
      ramp,
      ease: 'smooth',
      auto: true,
    });
  }

  // Keep the strongest zooms if analysis produced a swarm of them.
  zooms.sort((a, b) => b.scale * (b.end - b.start) - a.scale * (a.end - a.start));
  const kept = zooms.slice(0, opts.maxEvents).sort((a, b) => a.start - b.start);

  // Drop overlaps left over after sorting, keeping the earlier event.
  const final: ZoomEvent[] = [];
  for (const z of kept) {
    const prev = final[final.length - 1];
    if (prev && z.start < prev.end + 0.25) continue;
    final.push(z);
  }

  return { zooms: final, clicks: detectClicks(sm, gates.spread) };
}

/**
 * A click can't be observed directly, but it reliably produces a sharp,
 * localised spike in change — a button pressing in, a menu opening. Those make
 * good ripple positions. The spike threshold is relative for the same reason
 * the zoom gates are.
 */
function detectClicks(sm: MotionSample[], spreadGate: number): ClickMark[] {
  const rises: number[] = [];
  for (let i = 2; i < sm.length - 1; i++) {
    const r = sm[i].energy - sm[i - 2].energy;
    if (r > 0) rises.push(r);
  }
  if (rises.length < 10) return [];
  rises.sort((a, b) => a - b);
  const gate = quantile(rises, 0.93);
  if (gate <= 0) return [];

  const clicks: ClickMark[] = [];
  let lastT = -10;
  for (let i = 2; i < sm.length - 1; i++) {
    const m = sm[i];
    const rise = m.energy - sm[i - 2].energy;
    if (rise > gate && m.spread < spreadGate && m.t - lastT > 0.55) {
      clicks.push({ t: m.t, x: m.x, y: m.y, strength: clamp(rise / (gate * 2), 0.3, 1) });
      lastT = m.t;
    }
  }
  return clicks.slice(0, 400);
}
