import { cursorAt } from './analyze';
import { gradientById } from './backgrounds';
import type { Project } from './types';
import { applyEase, clamp, roundRect } from './util';

export type Ctx2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

export type FrameInput = {
  source: CanvasImageSource | null;
  sourceW: number;
  sourceH: number;
  cam?: CanvasImageSource | null;
  camW?: number;
  camH?: number;
  /** Source-time seconds — drives zoom and ripple timing. */
  tSrc: number;
  /** Pre-decoded background image, if the project uses one. */
  bgImage?: CanvasImageSource | null;
};

export type ZoomState = { scale: number; x: number; y: number; amount: number };

/** How far a following zoom may drift from its anchor, in normalised units. */
const FOLLOW_LEASH = 0.16;

/** The effective zoom at a moment of source time. */
export function computeZoom(p: Project, t: number): ZoomState {
  let best: ZoomState = { scale: 1, x: 0.5, y: 0.5, amount: 0 };
  for (const z of p.zooms) {
    if (t < z.start || t > z.end) continue;
    const ramp = Math.max(0.01, Math.min(z.ramp, (z.end - z.start) / 2));
    let prog = 1;
    if (t < z.start + ramp) prog = (t - z.start) / ramp;
    else if (t > z.end - ramp) prog = (z.end - t) / ramp;
    prog = applyEase(clamp(prog, 0, 1), z.ease);
    if (prog <= best.amount) continue;

    let fx = z.x;
    let fy = z.y;
    if (z.follow) {
      const c = cursorAt(p.cursor, t, p.cursorFx.smoothing);
      if (c) {
        // Track the pointer, but on a leash: an unrestrained follow swings the
        // frame around on every flick of the mouse and reads as a wobble.
        fx = z.x + clamp((c.x - z.x) * 0.6, -FOLLOW_LEASH, FOLLOW_LEASH);
        fy = z.y + clamp((c.y - z.y) * 0.6, -FOLLOW_LEASH, FOLLOW_LEASH);
      }
    }
    best = { scale: 1 + (z.scale - 1) * prog, x: clamp(fx, 0, 1), y: clamp(fy, 0, 1), amount: prog };
  }
  return best;
}

function paintBackground(ctx: Ctx2D, W: number, H: number, p: Project, bgImage?: CanvasImageSource | null) {
  const bg = p.background;
  if (bg.kind === 'none') {
    ctx.clearRect(0, 0, W, H);
    return;
  }
  if (bg.kind === 'solid') {
    ctx.fillStyle = bg.color;
    ctx.fillRect(0, 0, W, H);
    return;
  }
  if (bg.kind === 'image' && bgImage) {
    // Cover-fit the image so it never letterboxes.
    const iw = (bgImage as HTMLImageElement).width || W;
    const ih = (bgImage as HTMLImageElement).height || H;
    const s = Math.max(W / iw, H / ih);
    const dw = iw * s;
    const dh = ih * s;
    ctx.save();
    if (bg.blur > 0) ctx.filter = `blur(${bg.blur}px)`;
    ctx.drawImage(bgImage, (W - dw) / 2, (H - dh) / 2, dw, dh);
    ctx.restore();
    return;
  }

  const g = gradientById(bg.preset);
  const grad = ctx.createLinearGradient(0, 0, W, H);
  grad.addColorStop(0, g.stops[0]);
  grad.addColorStop(1, g.stops[1]);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);

  if (g.bloom) {
    const r = g.bloom.r * Math.max(W, H);
    const rg = ctx.createRadialGradient(g.bloom.x * W, g.bloom.y * H, 0, g.bloom.x * W, g.bloom.y * H, r);
    rg.addColorStop(0, g.bloom.color);
    rg.addColorStop(1, 'transparent');
    ctx.fillStyle = rg;
    ctx.fillRect(0, 0, W, H);
  }
}

function paintVignette(ctx: Ctx2D, W: number, H: number, strength: number) {
  if (strength <= 0) return;
  const g = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.25, W / 2, H / 2, Math.max(W, H) * 0.75);
  g.addColorStop(0, 'rgba(0,0,0,0)');
  g.addColorStop(1, `rgba(0,0,0,${clamp(strength, 0, 1) * 0.75})`);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
}

/** Where the video sits on the canvas, before zoom. */
export function stageRect(W: number, H: number, srcW: number, srcH: number, padding: number) {
  const pad = clamp(padding, 0, 0.35) * Math.min(W, H);
  const availW = W - pad * 2;
  const availH = H - pad * 2;
  const s = Math.min(availW / srcW, availH / srcH);
  const w = srcW * s;
  const h = srcH * s;
  return { x: (W - w) / 2, y: (H - h) / 2, w, h };
}

/** Renders one composed frame. Pure with respect to the canvas — safe to call per rAF. */
export function renderFrame(ctx: Ctx2D, W: number, H: number, p: Project, f: FrameInput) {
  ctx.save();
  ctx.clearRect(0, 0, W, H);
  paintBackground(ctx, W, H, p, f.bgImage);
  paintVignette(ctx, W, H, p.frame.vignette);

  if (!f.source || f.sourceW === 0 || f.sourceH === 0) {
    ctx.restore();
    return;
  }

  const st = stageRect(W, H, f.sourceW, f.sourceH, p.frame.padding);
  // Scale the corner radius with the stage so it looks right at every export size.
  const radius = p.frame.radius * (st.w / 1280);

  if (p.frame.shadow > 0) {
    ctx.save();
    ctx.shadowColor = `rgba(0,0,0,${clamp(p.frame.shadow, 0, 1) * 0.75})`;
    ctx.shadowBlur = Math.max(8, st.w * 0.05 * p.frame.shadow);
    ctx.shadowOffsetY = st.h * 0.025 * p.frame.shadow;
    ctx.fillStyle = 'rgba(0,0,0,1)';
    roundRect(ctx, st.x, st.y, st.w, st.h, radius);
    ctx.fill();
    ctx.restore();
  }

  const z = computeZoom(p, f.tSrc);
  const dw = st.w * z.scale;
  const dh = st.h * z.scale;
  // Centre the focal point, then clamp so the video always covers the stage.
  const dx = clamp(st.x + st.w / 2 - z.x * dw, st.x + st.w - dw, st.x);
  const dy = clamp(st.y + st.h / 2 - z.y * dh, st.y + st.h - dh, st.y);

  ctx.save();
  roundRect(ctx, st.x, st.y, st.w, st.h, radius);
  ctx.clip();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(f.source, dx, dy, dw, dh);

  // Pointer effects sit inside the clip so they zoom with the content.
  paintCursorGlow(ctx, p, f.tSrc, dx, dy, dw, dh);
  if (p.cursorFx.ripples) paintClicks(ctx, p, f.tSrc, dx, dy, dw, dh);

  if (p.spotlight > 0 && z.amount > 0) {
    const cx = dx + z.x * dw;
    const cy = dy + z.y * dh;
    const r = Math.min(st.w, st.h) * 0.42;
    const g = ctx.createRadialGradient(cx, cy, r * 0.3, cx, cy, r * 1.6);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(1, `rgba(0,0,0,${clamp(p.spotlight, 0, 1) * 0.6 * z.amount})`);
    ctx.fillStyle = g;
    ctx.fillRect(st.x, st.y, st.w, st.h);
  }
  ctx.restore();

  if (p.frame.border > 0) {
    ctx.save();
    ctx.strokeStyle = `rgba(255,255,255,${clamp(p.frame.border, 0, 1) * 0.35})`;
    ctx.lineWidth = Math.max(1, st.w / 900);
    roundRect(ctx, st.x, st.y, st.w, st.h, radius);
    ctx.stroke();
    ctx.restore();
  }

  if (p.cam.enabled && f.cam && f.camW && f.camH) {
    paintCam(ctx, W, H, p, f.cam, f.camW, f.camH);
  }

  ctx.restore();
}

/**
 * A soft glow tied to the recovered pointer path. The real pointer is baked into
 * the captured pixels and cannot be removed, so this lifts it out of the frame
 * rather than replacing it.
 */
function paintCursorGlow(ctx: Ctx2D, p: Project, t: number, dx: number, dy: number, dw: number, dh: number) {
  const fx = p.cursorFx;
  if (fx.highlight <= 0 || p.cursor.length === 0) return;
  const c = cursorAt(p.cursor, t, fx.smoothing);
  if (!c) return;

  const cx = dx + c.x * dw;
  const cy = dy + c.y * dh;
  const r = Math.max(8, clamp(fx.highlightSize, 0.01, 0.2) * Math.min(dw, dh));
  const a = clamp(fx.highlight, 0, 1);

  ctx.save();
  const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
  g.addColorStop(0, `rgba(255,255,255,${0.3 * a})`);
  g.addColorStop(0.55, `rgba(255,255,255,${0.11 * a})`);
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = `rgba(255,255,255,${0.34 * a})`;
  ctx.lineWidth = Math.max(1, r * 0.045);
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.62, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

const RIPPLE_LIFE = 0.62;

function paintClicks(ctx: Ctx2D, p: Project, t: number, dx: number, dy: number, dw: number, dh: number) {
  for (const c of p.clicks) {
    const age = t - c.t;
    if (age < 0 || age > RIPPLE_LIFE) continue;
    const k = age / RIPPLE_LIFE;
    const cx = dx + c.x * dw;
    const cy = dy + c.y * dh;
    const r = (0.012 + k * 0.035) * dw;
    ctx.save();
    ctx.globalAlpha = (1 - k) * 0.55 * c.strength;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = Math.max(1.5, dw * 0.0035) * (1 - k * 0.6);
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.globalAlpha = (1 - k) * 0.22 * c.strength;
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.45, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

function paintCam(ctx: Ctx2D, W: number, H: number, p: Project, cam: CanvasImageSource, camW: number, camH: number) {
  const c = p.cam;
  const size = clamp(c.size, 0.08, 0.5) * H;
  const margin = clamp(c.margin, 0, 0.2) * Math.min(W, H);
  const w = size;
  const h = size;
  const x = c.corner === 'tl' || c.corner === 'bl' ? margin : W - w - margin;
  const y = c.corner === 'tl' || c.corner === 'tr' ? margin : H - h - margin;
  const radius = c.shape === 'circle' ? w / 2 : c.shape === 'rounded' ? w * 0.18 : 0;

  if (c.shadow) {
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.5)';
    ctx.shadowBlur = w * 0.18;
    ctx.shadowOffsetY = w * 0.04;
    ctx.fillStyle = '#000';
    roundRect(ctx, x, y, w, h, radius);
    ctx.fill();
    ctx.restore();
  }

  ctx.save();
  roundRect(ctx, x, y, w, h, radius);
  ctx.clip();
  // Centre-crop the webcam to a square so faces stay framed.
  const s = Math.max(w / camW, h / camH);
  const dw = camW * s;
  const dh = camH * s;
  let ox = x + (w - dw) / 2;
  const oy = y + (h - dh) / 2;
  if (c.mirror) {
    ctx.translate(x + w, 0);
    ctx.scale(-1, 1);
    ox = w - (ox - x) - dw + x;
    ctx.drawImage(cam, ox - x, oy, dw, dh);
  } else {
    ctx.drawImage(cam, ox, oy, dw, dh);
  }
  ctx.restore();

  ctx.save();
  ctx.strokeStyle = 'rgba(255,255,255,0.28)';
  ctx.lineWidth = Math.max(1, w / 90);
  roundRect(ctx, x, y, w, h, radius);
  ctx.stroke();
  ctx.restore();
}

export const ASPECTS: Record<string, number | null> = {
  '16:9': 16 / 9,
  '9:16': 9 / 16,
  '1:1': 1,
  '4:3': 4 / 3,
  source: null,
};

const QUALITY_HEIGHT: Record<string, number> = { '720p': 720, '1080p': 1080, '1440p': 1440, '4k': 2160 };

/** Output pixel dimensions, always even so H.264 encoders accept them. */
export function outputSize(aspect: string, quality: string, srcW: number, srcH: number) {
  const ratio = ASPECTS[aspect] ?? srcW / srcH;
  const h = QUALITY_HEIGHT[quality] ?? 1080;
  const w = Math.round(h * ratio);
  return { width: w + (w % 2), height: h + (h % 2) };
}
