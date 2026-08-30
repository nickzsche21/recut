import { useEffect, useRef } from 'react';
import { renderFrame } from '../lib/render';
import { defaultProject, type MotionSample, type Project } from '../lib/types';
import { clamp } from '../lib/util';

/**
 * Composited preview shown while recording — the wallpaper, framing and a live
 * zoom that follows the motion tracker. The zooms baked into the final file are
 * computed properly once the take ends; this exists so the look is visible from
 * the first second instead of being a surprise after you stop.
 */
export default function LivePreview({
  videoRef,
  peek,
  onZoomingChange,
}: {
  videoRef: React.RefObject<HTMLVideoElement | null>;
  peek: () => MotionSample | null;
  onZoomingChange?: (zooming: boolean) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const projectRef = useRef<Project>({
    ...defaultProject(),
    // Zooms are driven imperatively below rather than from the project.
    zooms: [],
    clicks: [],
    cam: { ...defaultProject().cam, enabled: false },
  });

  useEffect(() => {
    let raf = 0;
    // Scale-free activity gate: compare against a decaying running maximum, so
    // this works on a quiet editor and a busy dashboard alike.
    let runningMax = 0;
    let scale = 1;
    let fx = 0.5;
    let fy = 0.5;
    let wasZooming = false;

    const tick = () => {
      raf = requestAnimationFrame(tick);
      const canvas = canvasRef.current;
      const v = videoRef.current;
      if (!canvas || !v) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const m = peek();
      if (m) {
        runningMax = Math.max(m.energy, runningMax * 0.995);
        const active = runningMax > 0 && m.energy > runningMax * 0.3 && m.spread < 0.35;
        const targetScale = active ? clamp(1 + (0.5 - m.spread) * 2.4, 1, 2) : 1;
        const targetX = active ? m.x : 0.5;
        const targetY = active ? m.y : 0.5;

        // Slow easing keeps the preview calm; a twitchy live zoom reads as a bug.
        scale += (targetScale - scale) * 0.045;
        fx += (targetX - fx) * 0.06;
        fy += (targetY - fy) * 0.06;

        const zooming = scale > 1.08;
        if (zooming !== wasZooming) {
          wasZooming = zooming;
          onZoomingChange?.(zooming);
        }
      }

      const p = projectRef.current;
      // One synthetic zoom spanning "now" reuses the real compositor path.
      p.zooms = scale > 1.005 ? [
        { id: 'live', start: -1, end: 1e9, x: fx, y: fy, scale, ramp: 0.01, ease: 'linear', auto: true, follow: false },
      ] : [];

      renderFrame(ctx, canvas.width, canvas.height, p, {
        source: v.readyState >= 2 ? v : null,
        sourceW: v.videoWidth,
        sourceH: v.videoHeight,
        tSrc: 0,
      });
    };

    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [videoRef, peek, onZoomingChange]);

  return <canvas ref={canvasRef} width={1280} height={720} className="w-full aspect-video block bg-ink-950" />;
}
