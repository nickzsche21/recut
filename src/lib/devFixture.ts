/**
 * Dev-only: builds a synthetic take so the editor and export path can be driven
 * without a real screen capture. Stripped from production builds.
 */
import { BufferTarget, CanvasSource, Mp4OutputFormat, Output, QUALITY_MEDIUM } from 'mediabunny';
import type { MotionSample, Recording } from './types';

export async function makeSyntheticTake(seconds = 5, fps = 30): Promise<Recording> {
  const W = 1280;
  const H = 720;
  const canvas = new OffscreenCanvas(W, H);
  const g = canvas.getContext('2d');
  if (!g) throw new Error('no 2d context');

  const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target: new BufferTarget() });
  const src = new CanvasSource(canvas, { codec: 'avc', quality: QUALITY_MEDIUM, keyFrameInterval: 1 });
  output.addVideoTrack(src, { frameRate: fps });
  await output.start();

  const motion: MotionSample[] = [];
  const total = seconds * fps;
  for (let f = 0; f < total; f++) {
    const t = f / fps;
    g.fillStyle = '#101018';
    g.fillRect(0, 0, W, H);
    g.fillStyle = '#2c2c38';
    for (let i = 0; i < 12; i++) g.fillRect(40, 40 + i * 52, 300, 30);

    // First half: fidgeting in one spot (should earn a zoom).
    // Second half: a wide sweep (should stay wide).
    const dwell = t < seconds * 0.56;
    const bx = dwell ? 0.72 + Math.sin(t * 9) * 0.012 : 0.1 + ((t - seconds * 0.56) / (seconds * 0.44)) * 0.8;
    const by = dwell ? 0.3 + Math.cos(t * 7) * 0.012 : 0.8;

    g.fillStyle = '#f43f5e';
    g.fillRect(bx * W - 40, by * H - 40, 80, 80);
    g.fillStyle = '#fff';
    g.font = '28px sans-serif';
    g.fillText(`${t.toFixed(1)}s`, bx * W - 26, by * H + 8);

    if (f % 3 === 0) {
      motion.push({ t, x: bx, y: by, energy: dwell ? 0.09 : 0.05, spread: dwell ? 0.12 : 0.62 });
    }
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
    motion,
  };
}
