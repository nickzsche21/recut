import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useStore } from '../lib/store';
import type { ZoomEvent } from '../lib/types';
import { clamp, formatTime } from '../lib/util';
import { IconPause, IconPlay, IconScissors, IconTrash, IconZoom } from './Icons';

type Drag =
  | { kind: 'seek' }
  | { kind: 'select'; anchor: number }
  | { kind: 'move'; id: string; grabOffset: number; len: number }
  | { kind: 'edge'; id: string; edge: 'l' | 'r' };

const ROW_H = 30;

export default function Timeline() {
  const rec = useStore((s) => s.recording);
  const project = useStore((s) => s.project);
  const playhead = useStore((s) => s.playhead);
  const playing = useStore((s) => s.playing);
  const setPlayhead = useStore((s) => s.setPlayhead);
  const setPlaying = useStore((s) => s.setPlaying);
  const selected = useStore((s) => s.selectedZoom);
  const select = useStore((s) => s.select);
  const updateZoom = useStore((s) => s.updateZoom);
  const removeZoom = useStore((s) => s.removeZoom);
  const addZoom = useStore((s) => s.addZoomAtPlayhead);
  const addCut = useStore((s) => s.addCut);
  const removeCut = useStore((s) => s.removeCut);
  const removeSpeed = useStore((s) => s.removeSpeed);
  const patch = useStore((s) => s.patch);
  const commit = useStore((s) => s.commit);

  const scrollRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const sparkRef = useRef<HTMLCanvasElement>(null);
  const [zoomLevel, setZoomLevel] = useState(1);
  const [width, setWidth] = useState(900);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [selection, setSelection] = useState<{ a: number; b: number } | null>(null);

  const map = useStore((s) => s.timeMap)();
  const duration = map.duration || 0.001;
  const innerW = Math.max(width, width * zoomLevel);

  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    setWidth(el.clientWidth);
    return () => ro.disconnect();
  }, []);

  const outToPx = useCallback((t: number) => (t / duration) * innerW, [duration, innerW]);
  const pxToOut = useCallback(
    (px: number) => clamp((px / innerW) * duration, 0, duration),
    [duration, innerW],
  );

  const localX = (clientX: number) => {
    const el = trackRef.current;
    if (!el) return 0;
    return clientX - el.getBoundingClientRect().left;
  };

  // --- Motion sparkline -----------------------------------------------------
  useEffect(() => {
    const canvas = sparkRef.current;
    if (!canvas || !rec) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(innerW * dpr);
    canvas.height = Math.round(38 * dpr);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, innerW, 38);

    const motion = rec.motion;
    if (motion.length < 2) return;

    const grad = ctx.createLinearGradient(0, 0, 0, 38);
    grad.addColorStop(0, 'rgba(139,92,246,0.55)');
    grad.addColorStop(1, 'rgba(139,92,246,0.05)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(0, 38);

    const step = Math.max(1, Math.floor(innerW / 900));
    for (let px = 0; px <= innerW; px += step) {
      const tSrc = map.outToSrc((px / innerW) * duration);
      // Nearest motion sample; the series is uniformly spaced at 10 Hz.
      const idx = clamp(Math.round(tSrc * 10), 0, motion.length - 1);
      const e = motion[idx]?.energy ?? 0;
      ctx.lineTo(px, 38 - clamp(e * 7, 0, 1) * 34);
    }
    ctx.lineTo(innerW, 38);
    ctx.closePath();
    ctx.fill();
  }, [rec, innerW, duration, map]);

  // --- Pointer handling -----------------------------------------------------
  const onPointerDownTrack = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const t = pxToOut(localX(e.clientX));
    if (e.shiftKey) {
      setDrag({ kind: 'select', anchor: t });
      setSelection({ a: t, b: t });
    } else {
      setDrag({ kind: 'seek' });
      setPlayhead(t);
      setSelection(null);
    }
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (!drag) return;
    const t = pxToOut(localX(e.clientX));
    if (drag.kind === 'seek') setPlayhead(t);
    else if (drag.kind === 'select') setSelection({ a: Math.min(drag.anchor, t), b: Math.max(drag.anchor, t) });
    else if (drag.kind === 'move') {
      const startOut = clamp(t - drag.grabOffset, 0, duration - drag.len);
      updateZoom(drag.id, {
        start: map.outToSrc(startOut),
        end: map.outToSrc(clamp(startOut + drag.len, 0, duration)),
      });
    } else if (drag.kind === 'edge') {
      const z = project.zooms.find((x) => x.id === drag.id);
      if (!z) return;
      const src = map.outToSrc(t);
      if (drag.edge === 'l') updateZoom(z.id, { start: Math.min(src, z.end - 0.25) });
      else updateZoom(z.id, { end: Math.max(src, z.start + 0.25) });
    }
  };

  const endDrag = () => {
    if (drag && (drag.kind === 'move' || drag.kind === 'edge')) commit();
    setDrag(null);
  };

  // --- Keyboard -------------------------------------------------------------
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = document.activeElement;
      if (el instanceof HTMLInputElement || el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement) return;
      const mod = e.metaKey || e.ctrlKey;

      if (e.code === 'Space') {
        e.preventDefault();
        setPlaying(!useStore.getState().playing);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setPlayhead(useStore.getState().playhead - (e.shiftKey ? 1 : 1 / 30));
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        setPlayhead(useStore.getState().playhead + (e.shiftKey ? 1 : 1 / 30));
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && selected) {
        e.preventDefault();
        removeZoom(selected);
      } else if (e.key === 'z' && !mod) {
        addZoom();
      } else if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) useStore.getState().redo();
        else useStore.getState().undo();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selected, removeZoom, addZoom, setPlaying, setPlayhead]);

  if (!rec) return null;

  const zoomBlocks = project.zooms
    .map((z) => ({ z, a: map.srcToOut(z.start), b: map.srcToOut(z.end) }))
    .filter((r): r is { z: ZoomEvent; a: number; b: number } => r.a !== null && r.b !== null && r.b > r.a);

  const applyCut = () => {
    if (!selection || selection.b - selection.a < 0.08) return;
    addCut({ start: map.outToSrc(selection.a), end: map.outToSrc(selection.b) });
    setSelection(null);
  };

  const applySpeed = (rate: number) => {
    if (!selection || selection.b - selection.a < 0.08) return;
    patch({
      speeds: [
        ...project.speeds,
        {
          id: Math.random().toString(36).slice(2, 10),
          start: map.outToSrc(selection.a),
          end: map.outToSrc(selection.b),
          rate,
        },
      ],
    });
    setSelection(null);
  };

  return (
    <div className="border-t border-ink-800 bg-ink-900/60 backdrop-blur">
      {/* Transport */}
      <div className="flex items-center gap-2 px-3 h-11 border-b border-ink-800/70">
        <button
          type="button"
          onClick={() => setPlaying(!playing)}
          className="w-8 h-8 rounded-lg bg-ink-800 hover:bg-ink-700 grid place-items-center text-ink-100 transition-colors"
          title={playing ? 'Pause (Space)' : 'Play (Space)'}
        >
          {playing ? <IconPause size={13} /> : <IconPlay size={13} />}
        </button>
        <div className="font-mono text-xs tabular-nums text-ink-200">
          {formatTime(playhead)}
          <span className="text-ink-500"> / {formatTime(duration)}</span>
        </div>

        <div className="w-px h-5 bg-ink-800 mx-1" />

        <button type="button" onClick={addZoom} className="btn btn-ghost py-1.5" title="Add a zoom here (Z)">
          <IconZoom size={13} />
          Zoom
        </button>

        {selection && selection.b - selection.a > 0.08 ? (
          <>
            <button type="button" onClick={applyCut} className="btn btn-ghost py-1.5 text-rec-400 border-rec-500/40">
              <IconScissors size={13} />
              Cut {formatTime(selection.b - selection.a)}
            </button>
            <button type="button" onClick={() => applySpeed(2)} className="btn btn-ghost py-1.5">
              2× speed
            </button>
            <button type="button" onClick={() => applySpeed(0.5)} className="btn btn-ghost py-1.5">
              0.5×
            </button>
          </>
        ) : (
          <span className="text-[11px] text-ink-500 hidden md:inline">Shift-drag the track to select a range</span>
        )}

        <div className="ml-auto flex items-center gap-1.5">
          <span className="field-label">Scale</span>
          {[1, 2, 4, 8].map((z) => (
            <button
              key={z}
              type="button"
              onClick={() => setZoomLevel(z)}
              className={`px-2 py-1 rounded-md text-[11px] font-mono transition-colors ${
                zoomLevel === z ? 'bg-ink-700 text-ink-100' : 'text-ink-500 hover:text-ink-300'
              }`}
            >
              {z}×
            </button>
          ))}
        </div>
      </div>

      {/* Tracks */}
      <div ref={scrollRef} className="overflow-x-auto overflow-y-hidden">
        <div
          ref={trackRef}
          className="relative"
          style={{ width: innerW }}
          onPointerDown={onPointerDownTrack}
          onPointerMove={onPointerMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
        >
          {/* Ruler */}
          <div className="h-5 relative border-b border-ink-800/60">
            {ticks(duration, innerW).map((t) => (
              <div key={t} className="absolute top-0 h-full flex items-end" style={{ left: outToPx(t) }}>
                <span className="text-[9px] font-mono text-ink-500 pl-1 -mb-px">{formatTime(t).slice(0, -3)}</span>
                <span className="absolute bottom-0 left-0 w-px h-1.5 bg-ink-700" />
              </div>
            ))}
          </div>

          {/* Video / motion track */}
          <div className="relative h-[38px] bg-ink-850/70 border-b border-ink-800/60 cursor-text">
            <canvas ref={sparkRef} className="absolute inset-0 w-full h-full pointer-events-none" style={{ width: innerW, height: 38 }} />
            <span className="absolute left-2 top-1.5 text-[10px] font-medium text-ink-500 pointer-events-none">
              Activity
            </span>

            {/* Speed ramps sit on the source track */}
            {project.speeds.map((s) => {
              const a = map.srcToOut(s.start);
              const b = map.srcToOut(s.end);
              if (a === null || b === null || b <= a) return null;
              return (
                <div
                  key={s.id}
                  className="absolute top-0 bottom-0 bg-amber-400/12 border-x border-amber-400/40 group"
                  style={{ left: outToPx(a), width: Math.max(2, outToPx(b) - outToPx(a)) }}
                >
                  <button
                    type="button"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={() => removeSpeed(s.id)}
                    title={`${s.rate}× — click to remove`}
                    className="absolute inset-0 w-full text-[10px] font-mono text-amber-300/90 hover:bg-amber-400/15"
                  >
                    {s.rate}×
                  </button>
                </div>
              );
            })}

            {selection && (
              <div
                className="absolute top-0 bottom-0 bg-rec-500/20 border-x border-rec-400 pointer-events-none"
                style={{ left: outToPx(selection.a), width: Math.max(1, outToPx(selection.b) - outToPx(selection.a)) }}
              />
            )}
          </div>

          {/* Zoom track */}
          <div className="relative bg-ink-900/70" style={{ height: ROW_H }}>
            <span className="absolute left-2 top-1.5 text-[10px] font-medium text-ink-500 pointer-events-none">
              Zooms
            </span>
            {zoomBlocks.map(({ z, a, b }) => {
              const left = outToPx(a);
              const w = Math.max(10, outToPx(b) - left);
              const active = selected === z.id;
              return (
                <div
                  key={z.id}
                  className={`absolute top-[5px] h-[20px] rounded-md border text-[10px] flex items-center px-1.5 overflow-hidden transition-shadow ${
                    active
                      ? 'bg-accent-500/40 border-accent-500 shadow-[0_0_0_1px_var(--color-accent-500)]'
                      : z.auto
                        ? 'bg-accent-500/18 border-accent-500/45 hover:bg-accent-500/28'
                        : 'bg-rec-500/20 border-rec-500/50 hover:bg-rec-500/30'
                  }`}
                  style={{ left, width: w, cursor: drag?.kind === 'move' ? 'grabbing' : 'grab' }}
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    (e.currentTarget.parentElement as HTMLElement).setPointerCapture(e.pointerId);
                    select(z.id);
                    setSelection(null);
                    setDrag({ kind: 'move', id: z.id, grabOffset: pxToOut(localX(e.clientX)) - a, len: b - a });
                  }}
                  onPointerMove={onPointerMove}
                  onPointerUp={endDrag}
                >
                  <span
                    className="absolute left-0 top-0 bottom-0 w-1.5 cursor-ew-resize hover:bg-white/25"
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      (e.currentTarget.closest('.relative') as HTMLElement)?.setPointerCapture(e.pointerId);
                      select(z.id);
                      setDrag({ kind: 'edge', id: z.id, edge: 'l' });
                    }}
                  />
                  <span className="truncate font-mono text-ink-100/90 pl-1">{z.scale.toFixed(1)}×</span>
                  <span
                    className="absolute right-0 top-0 bottom-0 w-1.5 cursor-ew-resize hover:bg-white/25"
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      (e.currentTarget.closest('.relative') as HTMLElement)?.setPointerCapture(e.pointerId);
                      select(z.id);
                      setDrag({ kind: 'edge', id: z.id, edge: 'r' });
                    }}
                  />
                </div>
              );
            })}
          </div>

          {/* Cuts */}
          {project.cuts.length > 0 && (
            <div className="relative h-[22px] bg-ink-900/40 border-t border-ink-800/60">
              <span className="absolute left-2 top-1 text-[10px] font-medium text-ink-500 pointer-events-none">Cuts</span>
              {project.cuts.map((c) => {
                const at = map.srcToOutClamped(c.start);
                return (
                  <button
                    key={c.id}
                    type="button"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={() => removeCut(c.id)}
                    title={`Cut ${formatTime(c.end - c.start)} — click to restore`}
                    className="absolute top-[3px] h-4 px-1 rounded bg-rec-500/25 border border-rec-500/50 text-[9px] font-mono text-rec-400 hover:bg-rec-500/40 flex items-center gap-1"
                    style={{ left: Math.max(0, outToPx(at) - 8) }}
                  >
                    <IconTrash size={9} />
                    {formatTime(c.end - c.start).slice(0, -3)}
                  </button>
                );
              })}
            </div>
          )}

          {/* Playhead */}
          <div
            className="absolute top-0 bottom-0 w-px bg-rec-400 pointer-events-none z-10"
            style={{ left: outToPx(playhead) }}
          >
            <span className="absolute -top-0 -left-[4px] w-[9px] h-[9px] rounded-b-sm bg-rec-400" />
          </div>
        </div>
      </div>
    </div>
  );
}

function ticks(duration: number, width: number) {
  const targetPx = 90;
  const rough = (duration / width) * targetPx;
  const steps = [0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600];
  const step = steps.find((s) => s >= rough) ?? 600;
  const out: number[] = [];
  for (let t = 0; t <= duration; t += step) out.push(Number(t.toFixed(3)));
  return out;
}
