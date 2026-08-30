/**
 * Dev-only: builds a synthetic take with a real drawn pointer, so the analysis
 * pass can be exercised without a live screen capture. Stripped from production.
 */
import { BufferTarget, CanvasSource, Mp4OutputFormat, Output, QUALITY_MEDIUM } from 'mediabunny';
import type { Recording } from './types';

const W = 1280;
const H = 720;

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

function drawPointer(g: OffscreenCanvasRenderingContext2D, x: number, y: number) {
  // A conventional arrow: white fill, dark outline, about 20px tall at 720p.
  g.save();
  g.translate(x, y);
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
  g.lineWidth = 1.4;
  g.fill();
  g.stroke();
  g.restore();
}

export async function makeSyntheticTake(seconds = 8, fps = 30): Promise<Recording> {
  const canvas = new OffscreenCanvas(W, H);
  const g = canvas.getContext('2d');
  if (!g) throw new Error('no 2d context');

  const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target: new BufferTarget() });
  const src = new CanvasSource(canvas, { codec: 'avc', quality: QUALITY_MEDIUM, keyFrameInterval: 1 });
  output.addVideoTrack(src, { frameRate: fps });
  await output.start();

  const total = seconds * fps;
  const clickFrames = [Math.round(total * 0.3), Math.round(total * 0.42), Math.round(total * 0.85)];

  for (let f = 0; f < total; f++) {
    const t = f / fps;
    g.fillStyle = '#14141c';
    g.fillRect(0, 0, W, H);
    g.fillStyle = '#1d1d28';
    g.fillRect(0, 0, 320, H);
    g.fillStyle = '#2c2c3a';
    for (let i = 0; i < 11; i++) g.fillRect(28, 34 + i * 56, 240, 26);

    // A content pane that only repaints right around a "click".
    g.fillStyle = '#1a1a24';
    g.fillRect(380, 60, 820, 560);
    const clicking = clickFrames.some((cf) => f >= cf && f < cf + 4);
    const c = fixturePath(t, seconds);
    if (clicking) {
      g.fillStyle = '#3b3b52';
      g.fillRect(c.x * W - 60, c.y * H - 22, 130, 44);
    }

    drawPointer(g, c.x * W, c.y * H);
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
