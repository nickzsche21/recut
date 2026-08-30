import { useEffect, useRef, useState } from 'react';
import type { ExportProgress } from '../lib/exporter';
import { outputSize } from '../lib/render';
import { useStore } from '../lib/store';
import type { Format, Quality } from '../lib/types';
import { downloadBlob, formatBytes, formatTime } from '../lib/util';
import { IconCheck, IconClose, IconDownload } from './Icons';
import { Segmented, Toggle } from './bits';

export default function ExportDialog({ onClose }: { onClose: () => void }) {
  const rec = useStore((s) => s.recording);
  const project = useStore((s) => s.project);
  const settings = useStore((s) => s.exportSettings);
  const setExport = useStore((s) => s.setExport);
  const notify = useStore((s) => s.notify);
  const outDuration = useStore((s) => s.outDuration)();

  const [progress, setProgress] = useState<ExportProgress | null>(null);
  const [result, setResult] = useState<{ blob: Blob; filename: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !progress) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, progress]);

  if (!rec) return null;

  const { width, height } = outputSize(settings.aspect, settings.quality, rec.width, rec.height);
  const frames = Math.round(outDuration * settings.fps);

  const run = async () => {
    setError(null);
    setResult(null);
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setProgress({ phase: 'preparing', progress: 0, message: 'Loading the encoder' });
    try {
      // The encoder bundle is the heaviest dependency — keep it off the first paint.
      const { exportProject } = await import('../lib/exporter');
      const r = await exportProject(rec, project, settings, setProgress, ctrl.signal);
      setResult({ blob: r.blob, filename: r.filename });
      downloadBlob(r.blob, r.filename);
      notify(`Exported ${r.filename} · ${formatBytes(r.blob.size)}`);
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') {
        setProgress(null);
        return;
      }
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setProgress(null);
      abortRef.current = null;
    }
  };

  const busy = progress !== null;

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-ink-950/80 backdrop-blur-sm p-6">
      <div className="panel w-full max-w-md rise overflow-hidden">
        <header className="flex items-center justify-between px-5 h-13 py-3.5 border-b border-ink-800">
          <h2 className="font-semibold text-[15px]">Export</h2>
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            className="p-1.5 rounded-lg text-ink-400 hover:text-ink-100 hover:bg-ink-800 disabled:opacity-40"
          >
            <IconClose size={15} />
          </button>
        </header>

        <div className="p-5 space-y-4">
          <div>
            <span className="field-label mb-1.5 block">Format</span>
            <Segmented<Format>
              value={settings.format}
              onChange={(format) => setExport({ format })}
              className="w-full [&>button]:flex-1"
              options={[
                { value: 'mp4', label: 'MP4', title: 'H.264 — plays everywhere' },
                { value: 'webm', label: 'WebM', title: 'VP9 — smaller files' },
                { value: 'gif', label: 'GIF', title: 'No audio, capped at 20fps' },
              ]}
            />
          </div>

          <div>
            <span className="field-label mb-1.5 block">Resolution</span>
            <Segmented<Quality>
              value={settings.quality}
              onChange={(quality) => setExport({ quality })}
              className="w-full [&>button]:flex-1"
              options={[
                { value: '720p', label: '720p' },
                { value: '1080p', label: '1080p' },
                { value: '1440p', label: '1440p' },
                { value: '4k', label: '4K' },
              ]}
            />
          </div>

          <div>
            <span className="field-label mb-1.5 block">Frame rate</span>
            <Segmented<string>
              value={String(settings.fps)}
              onChange={(v) => setExport({ fps: Number(v) })}
              className="w-full [&>button]:flex-1"
              options={[
                { value: '24', label: '24' },
                { value: '30', label: '30' },
                { value: '60', label: '60' },
              ]}
            />
          </div>

          {settings.format !== 'gif' && rec.hasAudio && (
            <Toggle
              label="Include audio"
              checked={settings.includeAudio}
              onChange={(includeAudio) => setExport({ includeAudio })}
            />
          )}

          <div className="rounded-xl bg-ink-850 border border-ink-800 px-3.5 py-3 text-[12px] text-ink-300 font-mono space-y-1">
            <div className="flex justify-between">
              <span className="text-ink-500">Dimensions</span>
              <span>
                {width} × {height}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-ink-500">Duration</span>
              <span>{formatTime(outDuration)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-ink-500">Frames</span>
              <span>{frames.toLocaleString()}</span>
            </div>
          </div>

          {settings.format === 'gif' && (
            <p className="text-[11px] text-amber-300/80 leading-relaxed">
              GIF has no audio, caps at 20fps, and gets large fast. Keep it under about 15 seconds at 720p.
            </p>
          )}

          {error && (
            <div className="rounded-xl border border-rec-500/40 bg-rec-500/5 px-3.5 py-3 text-[12px] text-rec-400 leading-relaxed">
              {error}
            </div>
          )}

          {busy && (
            <div className="space-y-2">
              <div className="h-1.5 rounded-full bg-ink-800 overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-accent-500 to-rec-500 transition-[width] duration-200"
                  style={{ width: `${Math.round(progress.progress * 100)}%` }}
                />
              </div>
              <div className="flex justify-between text-[11px] font-mono text-ink-400">
                <span>{progress.message ?? progress.phase}</span>
                <span>
                  {Math.round(progress.progress * 100)}%
                  {progress.fps ? ` · ${progress.fps.toFixed(0)} fps` : ''}
                </span>
              </div>
            </div>
          )}

          {result && !busy && (
            <div className="flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/5 px-3.5 py-3 text-[12px] text-emerald-300">
              <IconCheck size={14} />
              <span className="flex-1 truncate">{result.filename}</span>
              <span className="font-mono text-emerald-400/70">{formatBytes(result.blob.size)}</span>
            </div>
          )}
        </div>

        <footer className="flex items-center gap-2 px-5 py-3.5 border-t border-ink-800 bg-ink-900/60">
          {busy ? (
            <button
              type="button"
              onClick={() => abortRef.current?.abort()}
              className="btn btn-ghost flex-1 py-2.5"
            >
              Cancel
            </button>
          ) : (
            <>
              <button type="button" onClick={onClose} className="btn btn-ghost py-2.5">
                Close
              </button>
              <button type="button" onClick={() => void run()} className="btn btn-rec flex-1 py-2.5">
                <IconDownload size={14} />
                {result ? 'Export again' : `Export ${settings.format.toUpperCase()}`}
              </button>
            </>
          )}
        </footer>
      </div>
    </div>
  );
}
