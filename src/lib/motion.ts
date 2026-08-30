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
    const a = m.energy > 0.004 ? alpha : alpha * 0.15;
    x += (m.x - x) * a;
    y += (m.y - y) * a;
    e += (m.energy - e) * 0.35;
    s += (m.spread - s) * 0.3;
    out.push({ t: m.t, x, y, energy: e, spread: s });
  }
  return out;
}

const median = (xs: number[]) => {
  if (xs.length === 0) return 0.5;
  const a = [...xs].sort((p, q) => p - q);
  return a[a.length >> 1];
};

/**
 * Turns a stream of motion readings into zoom events.
 *
 * A zoom is earned when activity stays energetic *and* spatially concentrated
 * for long enough — that pattern means the user is working in one spot, which
 * is exactly what a viewer wants magnified. Broad activity (scrolling, window
 * switching, video playback) stays wide.
 */
export function buildAutoZooms(
  samples: MotionSample[],
  duration: number,
  opts: AutoZoomOptions = defaultAutoZoom,
): { zooms: ZoomEvent[]; clicks: ClickMark[] } {
  if (samples.length < 8) return { zooms: [], clicks: [] };

  const sm = smoothSamples(samples);
  const sens = clamp(opts.sensitivity, 0, 1);
  const energyGate = 0.055 - sens * 0.045; // higher sensitivity -> lower bar
  const spreadGate = 0.24 + sens * 0.22;

  type Run = { i0: number; i1: number };
  const runs: Run[] = [];
  let open: Run | null = null;

  for (let i = 0; i < sm.length; i++) {
    const m = sm[i];
    const focused = m.energy > energyGate && m.spread < spreadGate;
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

  const zooms: ZoomEvent[] = [];
  for (const r of merged) {
    const t0 = sm[r.i0].t;
    const t1 = sm[r.i1].t;
    if (t1 - t0 < opts.minHold) continue;

    const slice = sm.slice(r.i0, r.i1 + 1);
    const x = median(slice.map((s) => s.x));
    const y = median(slice.map((s) => s.y));
    const spread = median(slice.map((s) => s.spread));

    // Tight activity earns a closer zoom; loose activity a gentler one.
    const scale = clamp(1 + (spreadGate - spread) * 4.2, 1.25, opts.maxScale);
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

  return { zooms: final, clicks: detectClicks(sm) };
}

/**
 * A click can't be observed directly, but it reliably produces a sharp,
 * localised spike in change — a button pressing in, a menu opening. Those make
 * good ripple positions.
 */
function detectClicks(sm: MotionSample[]): ClickMark[] {
  const clicks: ClickMark[] = [];
  let lastT = -10;
  for (let i = 2; i < sm.length - 1; i++) {
    const m = sm[i];
    const rise = m.energy - sm[i - 2].energy;
    if (rise > 0.05 && m.spread < 0.3 && m.t - lastT > 0.55) {
      clicks.push({ t: m.t, x: m.x, y: m.y, strength: clamp(rise * 6, 0.3, 1) });
      lastT = m.t;
    }
  }
  return clicks.slice(0, 400);
}
