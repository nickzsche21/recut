import { useEffect, useMemo, useRef, useState } from 'react';
import { computeZoom, outputSize, renderFrame, stageRect } from '../lib/render';
import { useStore } from '../lib/store';
import { clamp } from '../lib/util';

/**
 * Live preview. The <video> element drives playback (so audio stays in sync and
 * the browser does the decoding), while a canvas composites each frame.
 */
export default function Preview() {
  const rec = useStore((s) => s.recording);
  const project = useStore((s) => s.project);
  const playing = useStore((s) => s.playing);
  const playhead = useStore((s) => s.playhead);
  const setPlaying = useStore((s) => s.setPlaying);
  const exportSettings = useStore((s) => s.exportSettings);
  const selectedZoom = useStore((s) => s.selectedZoom);
  const updateZoom = useStore((s) => s.updateZoom);
  const commit = useStore((s) => s.commit);

  const videoRef = useRef<HTMLVideoElement>(null);
  const camRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const bgImgRef = useRef<HTMLImageElement | null>(null);
  const [ready, setReady] = useState(false);
  const [box, setBox] = useState({ w: 960, h: 540 });

  // Create and revoke object URLs in the same effect, so a remount can never
  // hand the <video> a URL that an earlier cleanup already revoked.
  const [url, setUrl] = useState<string | null>(null);
  const [camUrl, setCamUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!rec) {
      setUrl(null);
      return;
    }
    const u = URL.createObjectURL(rec.blob);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [rec]);

  useEffect(() => {
    if (!rec?.camBlob) {
      setCamUrl(null);
      return;
    }
    const u = URL.createObjectURL(rec.camBlob);
    setCamUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [rec]);

  const { width: outW, height: outH } = useMemo(
    () => outputSize(exportSettings.aspect, '1080p', rec?.width ?? 1920, rec?.height ?? 1080),
    [exportSettings.aspect, rec?.width, rec?.height],
  );
  const aspect = outW / outH;

  // Keep the canvas fitted to its container without ever exceeding 2x DPR.
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      const r = el.getBoundingClientRect();
      const w = Math.max(160, r.width);
      const h = Math.max(90, r.height);
      const fit = Math.min(w / aspect, h) ;
      setBox({ w: Math.round(fit * aspect), h: Math.round(fit) });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [aspect]);

  // Background image decode, cached across frames.
  useEffect(() => {
    const src = project.background.kind === 'image' ? project.background.imageUrl : undefined;
    if (!src) {
      bgImgRef.current = null;
      return;
    }
    const img = new Image();
    img.onload = () => {
      bgImgRef.current = img;
    };
    img.src = src;
  }, [project.background.kind, project.background.imageUrl]);

  // --- Playback -------------------------------------------------------------
  const mapRef = useRef(useStore.getState().timeMap());
  useEffect(() => {
    mapRef.current = useStore.getState().timeMap();
  }, [project.trimIn, project.trimOut, project.cuts, project.speeds, rec?.duration]);

  useEffect(() => {
    const v = videoRef.current;
    if (!v || !ready) return;
    if (playing) {
      const map = mapRef.current;
      const src = map.outToSrc(useStore.getState().playhead);
      if (Math.abs(v.currentTime - src) > 0.12) v.currentTime = src;
      void v.play().catch(() => setPlaying(false));
      void camRef.current?.play().catch(() => {});
    } else {
      v.pause();
      camRef.current?.pause();
    }
  }, [playing, ready, setPlaying]);

  // Seeking while paused.
  useEffect(() => {
    const v = videoRef.current;
    if (!v || !ready || playing) return;
    const src = mapRef.current.outToSrc(playhead);
    if (Math.abs(v.currentTime - src) > 0.02) v.currentTime = src;
    if (camRef.current && Math.abs(camRef.current.currentTime - src) > 0.1) camRef.current.currentTime = src;
  }, [playhead, ready, playing]);

  useEffect(() => {
    const v = videoRef.current;
    if (v) v.volume = clamp(project.audioGain, 0, 1);
  }, [project.audioGain]);

  // --- Render loop ----------------------------------------------------------
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      raf = requestAnimationFrame(tick);
      const canvas = canvasRef.current;
      const v = videoRef.current;
      if (!canvas || !v) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const st = useStore.getState();
      const map = mapRef.current;
      let tSrc = v.currentTime;

      if (st.playing) {
        // Hop over cut regions and honour per-segment speed.
        const segs = map.segments;
        const seg = segs.find((s) => tSrc >= s.srcStart - 0.02 && tSrc <= s.srcEnd + 0.02);
        if (!seg) {
          const next = segs.find((s) => s.srcStart > tSrc);
          if (next) {
            v.currentTime = next.srcStart;
            tSrc = next.srcStart;
          } else {
            st.setPlaying(false);
            st.setPlayhead(map.duration);
          }
        } else {
          if (Math.abs(v.playbackRate - seg.rate) > 0.01) v.playbackRate = seg.rate;
          if (tSrc >= seg.srcEnd - 0.005) {
            const next = segs[segs.indexOf(seg) + 1];
            if (next) {
              v.currentTime = next.srcStart;
              tSrc = next.srcStart;
            } else {
              st.setPlaying(false);
            }
          }
          st.setPlayhead(map.srcToOutClamped(tSrc));
        }
        const cam = camRef.current;
        if (cam && Math.abs(cam.currentTime - tSrc) > 0.25) cam.currentTime = tSrc;
      }

      renderFrame(ctx, canvas.width, canvas.height, st.project, {
        source: v.readyState >= 2 ? v : null,
        sourceW: v.videoWidth,
        sourceH: v.videoHeight,
        cam: camRef.current?.readyState && camRef.current.readyState >= 2 ? camRef.current : null,
        camW: camRef.current?.videoWidth,
        camH: camRef.current?.videoHeight,
        tSrc,
        bgImage: bgImgRef.current,
      });
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  // --- Drag the focal point of the selected zoom ---------------------------
  const [dragging, setDragging] = useState(false);
  const zoom = project.zooms.find((z) => z.id === selectedZoom);

  const pointToSource = (e: React.PointerEvent) => {
    const canvas = canvasRef.current;
    const v = videoRef.current;
    if (!canvas || !v || !v.videoWidth) return null;
    const r = canvas.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * canvas.width;
    const py = ((e.clientY - r.top) / r.height) * canvas.height;
    const st = stageRect(canvas.width, canvas.height, v.videoWidth, v.videoHeight, project.frame.padding);
    const zs = computeZoom(project.zooms, v.currentTime);
    const dw = st.w * zs.scale;
    const dh = st.h * zs.scale;
    const dx = clamp(st.x + st.w / 2 - zs.x * dw, st.x + st.w - dw, st.x);
    const dy = clamp(st.y + st.h / 2 - zs.y * dh, st.y + st.h - dh, st.y);
    return { x: clamp((px - dx) / dw, 0, 1), y: clamp((py - dy) / dh, 0, 1) };
  };

  return (
    <div ref={wrapRef} className="flex-1 min-h-0 grid place-items-center p-5 select-none">
      <div
        className="relative rounded-xl overflow-hidden shadow-[0_20px_60px_-20px_rgba(0,0,0,0.9)]"
        style={{ width: box.w, height: box.h }}
      >
        <canvas
          ref={canvasRef}
          width={Math.round(Math.min(box.w * Math.min(window.devicePixelRatio || 1, 2), 1920))}
          height={Math.round(
            (Math.min(box.w * Math.min(window.devicePixelRatio || 1, 2), 1920) / aspect),
          )}
          className={`w-full h-full block ${zoom ? 'cursor-crosshair' : 'cursor-default'}`}
          onPointerDown={(e) => {
            if (!zoom) return;
            (e.target as HTMLElement).setPointerCapture(e.pointerId);
            setDragging(true);
            const p = pointToSource(e);
            if (p) updateZoom(zoom.id, p);
          }}
          onPointerMove={(e) => {
            if (!dragging || !zoom) return;
            const p = pointToSource(e);
            if (p) updateZoom(zoom.id, p);
          }}
          onPointerUp={() => {
            if (dragging) {
              setDragging(false);
              commit();
            }
          }}
        />

        {zoom && (
          <div className="absolute top-2.5 left-2.5 px-2 py-1 rounded-lg bg-ink-950/80 backdrop-blur text-[11px] text-ink-200 pointer-events-none">
            Click the preview to move this zoom's focus
          </div>
        )}

        <video
          ref={videoRef}
          src={url ?? undefined}
          playsInline
          preload="auto"
          className="hidden"
          onLoadedMetadata={() => setReady(true)}
          onEnded={() => setPlaying(false)}
        />
        <video ref={camRef} src={camUrl ?? undefined} playsInline muted preload="auto" className="hidden" />
      </div>
    </div>
  );
}
