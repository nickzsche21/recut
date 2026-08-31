/**
 * Dev-only test material. Stripped from production builds.
 *
 * The "hard" variant matters more than the clean one: a real capture is 1080p,
 * lossily inter-frame encoded, full of antialiased text, and never actually
 * still — carets blink, clocks tick, panels breathe. Analysis that only works on
 * a clean synthetic render is analysis that does not work.
 */
import { BufferTarget, CanvasSource, Mp4OutputFormat, Output, QUALITY_LOW, QUALITY_MEDIUM } from 'mediabunny';
import type { Recording } from './types';

export type FixtureOpts = {
  seconds: number;
  fps: number;
  width: number;
  height: number;
  /** Lossy inter-frame encoding, text, and constant background churn. */
  hard: boolean;
};

export const HARD: FixtureOpts = { seconds: 8, fps: 30, width: 1920, height: 1080, hard: true };
export const CLEAN: FixtureOpts = { seconds: 8, fps: 30, width: 1280, height: 720, hard: false };

/** Ground-truth pointer path: travel, dwell, travel, dwell. */
export function fixturePath(t: number, seconds: number) {
  const a = { x: 0.28, y: 0.62 };
  const b = { x: 0.76, y: 0.3 };
  const p1 = seconds * 0.12;
  const p2 = seconds * 0.5;
  const p3 = seconds * 0.62;
  if (t < p1) return { x: 0.5 + (a.x - 0.5) * (t / p1), y: 0.5 + (a.y - 0.5) * (t / p1) };
  if (t < p2) return { x: a.x + Math.sin(t * 5) * 0.012, y: a.y + Math.cos(t * 4) * 0.012 };
  if (t < p3) {
    const k = (t - p2) / (p3 - p2);
    return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k };
  }
  return { x: b.x + Math.sin(t * 6) * 0.011, y: b.y + Math.cos(t * 5) * 0.011 };
}

function drawPointer(g: OffscreenCanvasRenderingContext2D, x: number, y: number, s: number) {
  g.save();
  g.translate(x, y);
  g.scale(s, s);
  g.beginPath();
  g.moveTo(0, 0);
  g.lineTo(0, 17);
  g.lineTo(4.5, 13);
  g.lineTo(7.5, 19.5);
  g.lineTo(10.5, 18);
  g.lineTo(7.5, 11.5);
  g.lineTo(12.5, 11);
  g.closePath();
  g.fillStyle = '#fff';
  g.strokeStyle = '#000';
  g.lineWidth = 1.4 / s;
  g.fill();
  g.stroke();
  g.restore();
}

export async function makeSyntheticTake(opts: Partial<FixtureOpts> = {}): Promise<Recording> {
  const o: FixtureOpts = { ...CLEAN, ...opts };
  const { width: W, height: H, fps, seconds, hard } = o;
  const canvas = new OffscreenCanvas(W, H);
  const g = canvas.getContext('2d');
  if (!g) throw new Error('no 2d context');

  const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target: new BufferTarget() });
  const src = new CanvasSource(canvas, {
    codec: 'avc',
    // Lossy, and keyframes 2s apart, so inter-frame artifacts actually appear.
    quality: hard ? QUALITY_LOW : QUALITY_MEDIUM,
    keyFrameInterval: hard ? 2 : 1,
  });
  output.addVideoTrack(src, { frameRate: fps });
  await output.start();

  const total = seconds * fps;
  const clickFrames = [Math.round(total * 0.3), Math.round(total * 0.42), Math.round(total * 0.85)];
  const scale = H / 720;
  const words = ['export', 'function', 'const', 'return', 'await', 'render', 'value', 'index'];

  for (let f = 0; f < total; f++) {
    const t = f / fps;
    g.fillStyle = '#14141c';
    g.fillRect(0, 0, W, H);
    g.fillStyle = '#1d1d28';
    g.fillRect(0, 0, 0.25 * W, H);

    if (hard) {
      // Antialiased text everywhere, like a real editor or docs page.
      g.font = `${13 * scale}px ui-monospace, monospace`;
      g.fillStyle = '#7a7a92';
      for (let i = 0; i < 22; i++) {
        let line = '';
        for (let w = 0; w < 5; w++) line += `${words[(i * 5 + w) % words.length]} `;
        g.fillText(line, 0.02 * W, (34 + i * 26) * scale);
      }
      g.fillStyle = '#9a9ab0';
      for (let i = 0; i < 26; i++) {
        let line = '';
        for (let w = 0; w < 11; w++) line += `${words[(i * 7 + w) % words.length]} `;
        g.fillText(line, 0.28 * W, (60 + i * 30) * scale);
      }
      // Constant background churn: a blinking caret and a ticking clock, both
      // far from the pointer, plus a panel that breathes.
      if (Math.floor(t * 2) % 2 === 0) {
        g.fillStyle = '#fff';
        g.fillRect(0.52 * W, 0.2 * H, 2 * scale, 18 * scale);
      }
      g.fillStyle = '#c8c8d6';
      g.fillText(new Date(t * 1000).toISOString().slice(11, 19), 0.9 * W, 0.05 * H);
      g.strokeStyle = `rgba(120,120,180,${0.25 + 0.15 * Math.sin(t * 3)})`;
      g.lineWidth = 2 * scale;
      g.strokeRect(0.3 * W, 0.72 * H, 0.5 * W, 0.2 * H);
    } else {
      g.fillStyle = '#2c2c3a';
      for (let i = 0; i < 11; i++) g.fillRect(28 * scale, (34 + i * 56) * scale, 240 * scale, 26 * scale);
    }

    const c = fixturePath(t, seconds);
    if (clickFrames.some((cf) => f >= cf && f < cf + 4)) {
      g.fillStyle = '#3b3b52';
      g.fillRect(c.x * W - 65 * scale, c.y * H - 22 * scale, 130 * scale, 44 * scale);
    }

    drawPointer(g, c.x * W, c.y * H, scale);
    await src.add(t, 1 / fps);
  }

  await output.finalize();
  const buffer = output.target.buffer;
  if (!buffer) throw new Error('fixture encode produced nothing');

  return {
    id: 'fixture',
    createdAt: Date.now(),
    blob: new Blob([buffer], { type: 'video/mp4' }),
    mimeType: 'video/mp4',
    width: W,
    height: H,
    duration: seconds,
    hasAudio: false,
    motion: [],
    cursor: [],
    cursorConfidence: 0,
    clicks: [],
  };
}
