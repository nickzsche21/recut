import { useState } from 'react';
import { useStore } from '../lib/store';
import type { Recording } from '../lib/types';
import { IconCheck, IconClose } from './Icons';

/** Plain-language verdict on why the edit came out the way it did. */
export function verdict(rec: Recording, zoomCount: number) {
  const s = rec.stats;
  if (s?.error) {
    return {
      level: 'bad' as const,
      title: "The recording couldn't be analysed",
      body: `${s.error} Your footage is safe — you can still trim, style and export it, and add zooms by hand.`,
    };
  }
  if (rec.displaySurface === 'browser') {
    return {
      level: 'bad' as const,
      title: 'You shared a browser tab, so there is no pointer to track',
      body:
        'Chrome does not draw the mouse cursor into a shared tab — it only appears when you share a window or a whole screen. ' +
        'Record again and pick Window or Entire Screen in the picker to get pointer tracking, cursor highlighting and click ripples.',
    };
  }
  if (rec.cursorConfidence < 0.25) {
    return {
      level: 'warn' as const,
      title: 'The pointer could not be picked out of this recording',
      body:
        (s && s.avgChangedFrac > 0.06
          ? 'Too much of the screen was changing at once — video playback, heavy animation or a busy dashboard will do that. '
          : 'The pointer never stood out clearly enough against the background. ') +
        'Zooms were placed from overall screen motion instead.',
    };
  }
  if (zoomCount === 0) {
    return {
      level: 'warn' as const,
      title: 'The pointer was tracked, but it never settled anywhere',
      body:
        'Zooms are placed where the pointer rests while something is happening. Constant movement, or a still screen, produces none. ' +
        'Try raising Sensitivity or lowering Minimum hold under Auto-zoom, then hit Redetect.',
    };
  }
  return {
    level: 'ok' as const,
    title: `${zoomCount} zoom${zoomCount === 1 ? '' : 's'} placed from your pointer`,
    body: `Tracked across ${(rec.cursorConfidence * 100).toFixed(0)}% of the recording, with ${rec.clicks.length} click${rec.clicks.length === 1 ? '' : 's'} detected.`,
  };
}

export function DiagnosticsBanner() {
  const rec = useStore((s) => s.recording);
  const zooms = useStore((s) => s.project.zooms.length);
  const [dismissed, setDismissed] = useState(false);
  if (!rec || dismissed) return null;

  const v = verdict(rec, zooms);
  if (v.level === 'ok') return null;

  const tone =
    v.level === 'bad'
      ? 'border-rec-500/40 bg-rec-500/8 text-rec-400'
      : 'border-amber-400/40 bg-amber-400/8 text-amber-300';

  return (
    <div className={`mx-3 mt-3 rounded-xl border px-4 py-3 flex items-start gap-3 ${tone} rise`}>
      <div className="flex-1 min-w-0">
        <div className="text-[13px] font-semibold">{v.title}</div>
        <div className="text-[12px] leading-relaxed opacity-90 mt-0.5">{v.body}</div>
      </div>
      <button
        type="button"
        onClick={() => setDismissed(true)}
        className="p-1 rounded-md opacity-60 hover:opacity-100 shrink-0"
        aria-label="Dismiss"
      >
        <IconClose size={14} />
      </button>
    </div>
  );
}

/** Raw numbers, plus a one-click copy so they can be reported verbatim. */
export function DiagnosticsPanel() {
  const rec = useStore((s) => s.recording);
  const project = useStore((s) => s.project);
  const [copied, setCopied] = useState(false);
  if (!rec) return null;

  const s = rec.stats;
  const rows: Array<[string, string]> = [
    ['Source', `${rec.width}×${rec.height} · ${rec.mimeType.split(';')[0]}`],
    ['Shared', rec.displaySurface ?? 'unknown'],
    ['Duration', `${rec.duration.toFixed(1)}s`],
    ['Frames analysed', s ? String(s.frames) : '—'],
    ['Pointer seen', s ? `${s.seen} frames (${(rec.cursorConfidence * 100).toFixed(0)}%)` : '—'],
    ['Frames too busy', s ? String(s.tooBusy) : '—'],
    ['Avg change/frame', s ? `${(s.avgChangedFrac * 100).toFixed(2)}%` : '—'],
    ['Zooms', `${project.zooms.length} (${project.zooms.filter((z) => z.auto).length} auto)`],
    ['Clicks', String(project.clicks.length)],
    ['Analysis time', s ? `${(s.ms / 1000).toFixed(1)}s` : '—'],
  ];
  if (s?.error) rows.push(['Error', s.error]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(rows.map(([k, v]) => `${k}: ${v}`).join('\n'));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* clipboard blocked — the numbers are on screen anyway */
    }
  };

  return (
    <div className="space-y-2">
      <div className="rounded-xl bg-ink-850 border border-ink-800 px-3 py-2.5 space-y-1">
        {rows.map(([k, v]) => (
          <div key={k} className="flex justify-between gap-3 text-[11px] font-mono">
            <span className="text-ink-500 shrink-0">{k}</span>
            <span className="text-ink-300 text-right truncate">{v}</span>
          </div>
        ))}
      </div>
      <button type="button" onClick={copy} className="btn btn-ghost w-full py-1.5 text-[11px]">
        {copied ? <IconCheck size={12} /> : null}
        {copied ? 'Copied' : 'Copy diagnostics'}
      </button>
    </div>
  );
}
