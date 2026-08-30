import type { Cut, SpeedRamp } from './types';
import { clamp } from './util';

/** A contiguous run of source time that survives trimming and cutting. */
export type Segment = {
  srcStart: number;
  srcEnd: number;
  rate: number;
  outStart: number;
  outEnd: number;
};

/**
 * Maps between source time (position in the raw recording) and output time
 * (position in the exported video), accounting for trim, cuts and speed ramps.
 */
export class TimeMap {
  readonly segments: Segment[];
  readonly duration: number;

  constructor(sourceDuration: number, trimIn: number, trimOut: number, cuts: Cut[], speeds: SpeedRamp[]) {
    const lo = clamp(trimIn, 0, sourceDuration);
    const hi = clamp(Number.isFinite(trimOut) ? trimOut : sourceDuration, lo, sourceDuration);

    // Subtract cut ranges from [lo, hi].
    const kept: Array<[number, number]> = [];
    const ordered = cuts
      .map((c) => [clamp(Math.min(c.start, c.end), lo, hi), clamp(Math.max(c.start, c.end), lo, hi)] as [number, number])
      .filter(([a, b]) => b - a > 1e-4)
      .sort((a, b) => a[0] - b[0]);

    let cursor = lo;
    for (const [a, b] of ordered) {
      if (a > cursor) kept.push([cursor, a]);
      cursor = Math.max(cursor, b);
    }
    if (cursor < hi) kept.push([cursor, hi]);

    // Split kept ranges at every speed-ramp boundary so each segment has one rate.
    const bounds = new Set<number>();
    for (const s of speeds) {
      bounds.add(s.start);
      bounds.add(s.end);
    }

    const rateAt = (t: number) => {
      // Last matching ramp wins, so newer edits override older ones.
      let rate = 1;
      for (const s of speeds) if (t >= s.start && t < s.end) rate = s.rate;
      return clamp(rate, 0.1, 10);
    };

    const segs: Segment[] = [];
    let outCursor = 0;
    for (const [a, b] of kept) {
      const inner = [...bounds].filter((t) => t > a + 1e-4 && t < b - 1e-4).sort((x, y) => x - y);
      const marks = [a, ...inner, b];
      for (let i = 0; i < marks.length - 1; i++) {
        const s0 = marks[i];
        const s1 = marks[i + 1];
        if (s1 - s0 < 1e-4) continue;
        const rate = rateAt((s0 + s1) / 2);
        const outLen = (s1 - s0) / rate;
        segs.push({ srcStart: s0, srcEnd: s1, rate, outStart: outCursor, outEnd: outCursor + outLen });
        outCursor += outLen;
      }
    }

    this.segments = segs;
    this.duration = outCursor;
  }

  /** Output time -> source time. Clamps to the nearest segment when out of range. */
  outToSrc(tOut: number): number {
    const segs = this.segments;
    if (segs.length === 0) return 0;
    if (tOut <= segs[0].outStart) return segs[0].srcStart;
    for (const s of segs) {
      if (tOut < s.outEnd) return s.srcStart + (tOut - s.outStart) * s.rate;
    }
    return segs[segs.length - 1].srcEnd;
  }

  /** Source time -> output time. Returns null when the source time was cut out. */
  srcToOut(tSrc: number): number | null {
    for (const s of this.segments) {
      if (tSrc >= s.srcStart && tSrc <= s.srcEnd) return s.outStart + (tSrc - s.srcStart) / s.rate;
    }
    return null;
  }

  /** Source time -> output time, snapping cut-out regions to the nearest kept edge. */
  srcToOutClamped(tSrc: number): number {
    const segs = this.segments;
    if (segs.length === 0) return 0;
    if (tSrc <= segs[0].srcStart) return 0;
    for (const s of segs) {
      if (tSrc <= s.srcEnd) {
        if (tSrc >= s.srcStart) return s.outStart + (tSrc - s.srcStart) / s.rate;
        return s.outStart;
      }
    }
    return this.duration;
  }
}
