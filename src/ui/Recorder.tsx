import { useCallback, useEffect, useRef, useState } from 'react';
import { captureSupported, listDevices, primeDevicePermissions, startCapture, type CaptureHandle } from '../lib/capture';
import { listTakes, deleteTake, takeToRecording, type StoredTake } from '../lib/persist';
import { useStore } from '../lib/store';
import type { MotionSample } from '../lib/types';
import { formatTime } from '../lib/util';
import LivePreview from './LivePreview';
import {
  IconCam,
  IconCamOff,
  IconGithub,
  IconMic,
  IconMicOff,
  IconMonitor,
  IconPause,
  IconPlay,
  IconSpeaker,
  IconStop,
  IconTrash,
  IconZoom,
} from './Icons';
import { Kbd } from './bits';

type Phase = 'idle' | 'counting' | 'recording' | 'processing';

export default function Recorder() {
  const loadRecording = useStore((s) => s.loadRecording);
  const notify = useStore((s) => s.notify);

  const [phase, setPhase] = useState<Phase>('idle');
  const [count, setCount] = useState(3);
  const [elapsed, setElapsed] = useState(0);
  const [paused, setPaused] = useState(false);
  const [activity, setActivity] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [analysis, setAnalysis] = useState<{ progress: number; message: string }>({ progress: 0, message: '' });

  const [mics, setMics] = useState<MediaDeviceInfo[]>([]);
  const [cams, setCams] = useState<MediaDeviceInfo[]>([]);
  const [micId, setMicId] = useState<string | null>(null);
  const [camId, setCamId] = useState<string | null>(null);
  const [systemAudio, setSystemAudio] = useState(true);
  const [preferMonitor, setPreferMonitor] = useState(false);
  const [countdown, setCountdown] = useState(3);
  const [takes, setTakes] = useState<StoredTake[]>([]);

  const handleRef = useRef<CaptureHandle | null>(null);
  const previewRef = useRef<HTMLVideoElement>(null);
  const supported = captureSupported();

  // Stable identity so the preview's render loop is never torn down mid-take.
  const peek = useCallback(() => handleRef.current?.peek() ?? null, []);

  const refreshTakes = useCallback(() => {
    void listTakes().then(setTakes);
  }, []);

  useEffect(() => {
    refreshTakes();
    void listDevices().then(({ mics: m, cams: c }) => {
      setMics(m);
      setCams(c);
    });
  }, [refreshTakes]);

  const finish = useCallback(async () => {
    const h = handleRef.current;
    if (!h) return;
    setPhase('processing');
    setAnalysis({ progress: 0, message: 'Finishing the take' });
    try {
      const rec = await h.stop();
      handleRef.current = null;
      if (rec.duration < 0.4) {
        setError('That recording was too short to keep. Try again and record for at least a second.');
        setPhase('idle');
        return;
      }

      // Everything that drives the edit is worked out here, from the decoded
      // file — not while recording, when this tab is backgrounded and throttled.
      // A failure here must never cost the take: the footage is the part that
      // cannot be recreated, so fall through to the editor without the analysis.
      try {
        const { analyzeRecording } = await import('../lib/analyze');
        const result = await analyzeRecording(rec.blob, setAnalysis);
        loadRecording({ ...rec, ...result });
      } catch (e) {
        loadRecording({
          ...rec,
          stats: {
            frames: 0,
            avgChangedFrac: 0,
            seen: 0,
            tooBusy: 0,
            ms: 0,
            error: e instanceof Error ? e.message : String(e),
          },
        });
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Recording failed.');
      setPhase('idle');
      handleRef.current = null;
    }
  }, [loadRecording]);

  // The browser's own "Stop sharing" bar should end the take too.
  useEffect(() => {
    const onEnded = () => {
      if (handleRef.current) void finish();
    };
    window.addEventListener('recut:share-ended', onEnded);
    return () => window.removeEventListener('recut:share-ended', onEnded);
  }, [finish]);

  useEffect(() => {
    if (phase !== 'recording') return;
    const id = window.setInterval(() => {
      const h = handleRef.current;
      if (!h) return;
      setElapsed(h.elapsed());
      setPaused(h.isPaused());
      setActivity(h.peek()?.energy ?? 0);
    }, 100);
    return () => window.clearInterval(id);
  }, [phase]);

  const begin = useCallback(async () => {
    setError(null);
    let handle: CaptureHandle;
    try {
      handle = await startCapture({ micDeviceId: micId, camDeviceId: camId, systemAudio, preferMonitor, fps: 30 });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setError(
        /permission|denied|NotAllowed/i.test(msg)
          ? 'Screen sharing was blocked. Allow it in the browser prompt, and on macOS give your browser Screen Recording access in System Settings › Privacy & Security.'
          : msg,
      );
      setPhase('idle');
      return;
    }

    handleRef.current = handle;
    if (previewRef.current) previewRef.current.srcObject = handle.screen;

    if (countdown > 0) {
      setPhase('counting');
      for (let n = countdown; n > 0; n--) {
        setCount(n);
        await new Promise((r) => setTimeout(r, 700));
        if (!handleRef.current) return; // cancelled mid-countdown
      }
    }
    setElapsed(0);
    setPhase('recording');
  }, [micId, camId, systemAudio, preferMonitor, countdown]);

  const cancel = useCallback(() => {
    handleRef.current?.cancel();
    handleRef.current = null;
    setPhase('idle');
  }, []);

  // Keyboard: space toggles pause, Esc cancels while recording.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (phase !== 'recording') return;
      const el = document.activeElement;
      if (el instanceof HTMLInputElement || el instanceof HTMLSelectElement) return;
      if (e.code === 'Space') {
        e.preventDefault();
        const h = handleRef.current;
        if (!h) return;
        if (h.isPaused()) h.resume();
        else h.pause();
        setPaused(h.isPaused());
      }
      if (e.key === 'Escape') cancel();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [phase, cancel]);

  const openTake = async (t: StoredTake) => {
    loadRecording(takeToRecording(t), t.project);
  };

  if (phase === 'recording' || phase === 'counting' || phase === 'processing') {
    return (
      <RecordingView
        phase={phase}
        count={count}
        elapsed={elapsed}
        paused={paused}
        activity={activity}
        previewRef={previewRef}
        peek={peek}
        analysis={analysis}
        onPauseToggle={() => {
          const h = handleRef.current;
          if (!h) return;
          if (h.isPaused()) h.resume();
          else h.pause();
          setPaused(h.isPaused());
        }}
        onStop={() => void finish()}
        onCancel={cancel}
      />
    );
  }

  return (
    <div className="min-h-full flex flex-col">
      <TopBar />

      <main className="flex-1 flex flex-col items-center justify-center px-6 py-10">
        <div className="w-full max-w-3xl rise">
          <div className="text-center mb-9">
            <h1 className="text-[2.6rem] leading-[1.05] font-semibold tracking-tight text-ink-100">
              Screen recording that
              <span className="bg-gradient-to-r from-rec-400 to-accent-500 bg-clip-text text-transparent"> edits itself</span>
            </h1>
            <p className="mt-3 text-[15px] text-ink-300 max-w-xl mx-auto leading-relaxed">
              Hit record. Recut watches where the action is and lays down the zooms for you, then
              hands back a framed, wallpapered demo. Nothing uploads — it all runs in this tab.
            </p>
          </div>

          {!supported && (
            <div className="mb-6 panel p-4 border-rec-500/40 bg-rec-500/5 text-sm text-rec-400">
              This browser can't capture the screen. Recut needs a Chromium desktop browser — Chrome, Edge, Arc, or Brave.
            </div>
          )}

          {error && (
            <div className="mb-6 panel p-4 border-rec-500/40 bg-rec-500/5 text-sm text-rec-400 leading-relaxed">
              {error}
            </div>
          )}

          <div className="panel p-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-4">
              <DevicePicker
                icon={micId ? <IconMic size={15} /> : <IconMicOff size={15} />}
                label="Microphone"
                value={micId ?? ''}
                devices={mics}
                offLabel="No microphone"
                onChange={setMicId}
                onNeedLabels={async () => {
                  await primeDevicePermissions();
                  const d = await listDevices();
                  setMics(d.mics);
                  setCams(d.cams);
                }}
              />
              <DevicePicker
                icon={camId ? <IconCam size={15} /> : <IconCamOff size={15} />}
                label="Webcam"
                value={camId ?? ''}
                devices={cams}
                offLabel="No webcam"
                onChange={setCamId}
                onNeedLabels={async () => {
                  await primeDevicePermissions();
                  const d = await listDevices();
                  setMics(d.mics);
                  setCams(d.cams);
                }}
              />
            </div>

            <div className="flex flex-wrap items-center gap-2 mb-5">
              <Chip active={systemAudio} onClick={() => setSystemAudio((v) => !v)} icon={<IconSpeaker size={14} />}>
                System audio
              </Chip>
              <Chip active={preferMonitor} onClick={() => setPreferMonitor((v) => !v)} icon={<IconMonitor size={14} />}>
                Prefer full screen
              </Chip>
              <div className="inline-flex items-center gap-1.5 ml-auto">
                <span className="field-label">Countdown</span>
                <select
                  value={countdown}
                  onChange={(e) => setCountdown(Number(e.target.value))}
                  className="bg-ink-850 border border-ink-700 rounded-lg text-xs px-2 py-1.5 text-ink-200"
                >
                  <option value={0}>Off</option>
                  <option value={3}>3s</option>
                  <option value={5}>5s</option>
                </select>
              </div>
            </div>

            <button
              type="button"
              disabled={!supported}
              onClick={() => void begin()}
              className="btn btn-rec w-full py-3.5 text-[15px]"
            >
              <span className="w-2.5 h-2.5 rounded-full bg-white/90" />
              Start recording
            </button>

            <p className="mt-3 text-center text-[11px] text-ink-400">
              System audio needs a Chrome tab or window share. <Kbd>Space</Kbd> pauses, <Kbd>Esc</Kbd> cancels.
            </p>
          </div>

          {takes.length > 0 && (
            <div className="mt-8">
              <h2 className="field-label mb-2.5">Recent takes</h2>
              <div className="space-y-1.5">
                {takes.slice(0, 6).map((t) => (
                  <div
                    key={t.id}
                    className="panel px-3.5 py-2.5 flex items-center gap-3 hover:border-ink-700 transition-colors"
                  >
                    <button
                      type="button"
                      onClick={() => void openTake(t)}
                      className="flex-1 flex items-center gap-3 text-left min-w-0"
                    >
                      <span className="w-8 h-8 rounded-lg bg-ink-800 grid place-items-center text-ink-400 shrink-0">
                        <IconPlay size={13} />
                      </span>
                      <span className="min-w-0">
                        <span className="block text-sm text-ink-100 truncate">{t.project.name}</span>
                        <span className="block text-[11px] text-ink-400 font-mono">
                          {formatTime(t.duration)} · {t.width}×{t.height} · {t.project.zooms.length} zooms
                        </span>
                      </span>
                    </button>
                    <button
                      type="button"
                      title="Delete take"
                      onClick={async () => {
                        await deleteTake(t.id);
                        refreshTakes();
                        notify('Take deleted');
                      }}
                      className="p-1.5 rounded-lg text-ink-500 hover:text-rec-400 hover:bg-ink-800 transition-colors"
                    >
                      <IconTrash size={14} />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          <FeatureRow />
        </div>
      </main>
    </div>
  );
}

function TopBar() {
  return (
    <header className="flex items-center justify-between px-5 h-14 border-b border-ink-800/70">
      <div className="flex items-center gap-2.5">
        <span className="w-7 h-7 rounded-lg bg-ink-900 border border-ink-700 grid place-items-center">
          <span className="w-2.5 h-2.5 rounded-full bg-rec-500" />
        </span>
        <span className="font-semibold tracking-tight">Recut</span>
        <span className="text-[10px] px-1.5 py-0.5 rounded-md bg-ink-800 text-ink-400 font-mono">beta</span>
      </div>
      <a
        href="https://github.com/nickzsche21/recut"
        target="_blank"
        rel="noreferrer"
        className="btn btn-ghost"
      >
        <IconGithub size={15} />
        Source
      </a>
    </header>
  );
}

function FeatureRow() {
  const items = [
    ['Auto-zoom', 'Motion analysis finds where you were working and zooms there.'],
    ['Nothing uploads', 'Capture, edit and encode all happen on your machine.'],
    ['Real MP4', 'Hardware H.264 via WebCodecs — not a screen-capture re-record.'],
  ];
  return (
    <div className="mt-10 grid grid-cols-1 sm:grid-cols-3 gap-3">
      {items.map(([t, d]) => (
        <div key={t} className="panel p-3.5">
          <div className="text-[13px] font-semibold text-ink-100 mb-1">{t}</div>
          <div className="text-[12px] text-ink-400 leading-relaxed">{d}</div>
        </div>
      ))}
    </div>
  );
}

function Chip({
  active,
  onClick,
  icon,
  children,
}: {
  active: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`btn ${active ? 'btn-solid' : 'btn-ghost'} ${active ? '' : 'text-ink-400'}`}
    >
      {icon}
      {children}
    </button>
  );
}

function DevicePicker({
  icon,
  label,
  value,
  devices,
  offLabel,
  onChange,
  onNeedLabels,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  devices: MediaDeviceInfo[];
  offLabel: string;
  onChange: (v: string | null) => void;
  onNeedLabels: () => Promise<void>;
}) {
  const unlabeled = devices.length > 0 && !devices[0].label;
  return (
    <label className="block">
      <span className="field-label mb-1 block">{label}</span>
      <div className="flex items-center gap-2 bg-ink-850 border border-ink-700 rounded-[10px] px-2.5 py-2">
        <span className="text-ink-400 shrink-0">{icon}</span>
        <select
          value={value}
          onFocus={() => {
            if (unlabeled) void onNeedLabels();
          }}
          onChange={(e) => onChange(e.target.value || null)}
          className="flex-1 bg-transparent text-[13px] text-ink-100 outline-none min-w-0"
        >
          <option value="">{offLabel}</option>
          {devices.map((d, i) => (
            <option key={d.deviceId} value={d.deviceId}>
              {d.label || `${label} ${i + 1}`}
            </option>
          ))}
        </select>
      </div>
    </label>
  );
}

function RecordingView({
  phase,
  count,
  elapsed,
  paused,
  activity,
  previewRef,
  peek,
  analysis,
  onPauseToggle,
  onStop,
  onCancel,
}: {
  phase: Phase;
  count: number;
  elapsed: number;
  paused: boolean;
  activity: number;
  previewRef: React.RefObject<HTMLVideoElement | null>;
  peek: () => MotionSample | null;
  analysis: { progress: number; message: string };
  onPauseToggle: () => void;
  onStop: () => void;
  onCancel: () => void;
}) {
  const [zooming, setZooming] = useState(false);
  return (
    <div className="min-h-full grid place-items-center px-6">
      <div className="w-full max-w-2xl text-center rise">
        {phase === 'counting' && (
          <div className="mb-8">
            <div className="text-[6rem] leading-none font-semibold tabular-nums text-ink-100">{count}</div>
            <p className="mt-2 text-sm text-ink-400">Get ready…</p>
          </div>
        )}

        {phase === 'processing' && (
          <div className="mb-8">
            <div className="text-lg font-medium text-ink-100">Working out the edit…</div>
            <p className="mt-1.5 text-sm text-ink-400">
              Following your pointer through the recording and placing the zooms.
            </p>
            <div className="mx-auto mt-4 w-72 h-1.5 rounded-full bg-ink-800 overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-accent-500 to-rec-500 transition-[width] duration-200"
                style={{ width: `${Math.round(analysis.progress * 100)}%` }}
              />
            </div>
            <p className="mt-2 text-[11px] font-mono text-ink-500">{analysis.message}</p>
          </div>
        )}

        <div className="panel overflow-hidden mb-6 relative">
          <LivePreview videoRef={previewRef} peek={peek} onZoomingChange={setZooming} />
          <video ref={previewRef} autoPlay muted playsInline className="hidden" />

          {zooming && (
            <div className="absolute top-2.5 left-2.5 flex items-center gap-1.5 px-2 py-1 rounded-lg bg-accent-500/85 backdrop-blur text-[11px] font-medium text-white">
              <IconZoom size={11} />
              Zooming
            </div>
          )}

          <div className="absolute bottom-2.5 left-2.5 right-2.5 text-[11px] text-ink-300/90 bg-ink-950/70 backdrop-blur rounded-lg px-2 py-1 text-left">
            This is the live look. The final zooms are worked out from the whole take when you stop —
            and every one of them stays editable.
          </div>
        </div>

        {phase === 'recording' && (
          <>
            <div className="flex items-center justify-center gap-3 mb-5">
              <span className={`w-2.5 h-2.5 rounded-full bg-rec-500 ${paused ? '' : 'rec-dot'}`} />
              <span className="text-3xl font-mono tabular-nums text-ink-100">{formatTime(elapsed)}</span>
              <span className="text-xs text-ink-400 uppercase tracking-wider">{paused ? 'Paused' : 'Recording'}</span>
            </div>

            <div className="mx-auto w-56 h-1 rounded-full bg-ink-800 overflow-hidden mb-6" title="Screen activity">
              <div
                className="h-full bg-gradient-to-r from-accent-500 to-rec-500 transition-[width] duration-150"
                style={{ width: `${Math.min(100, activity * 900)}%` }}
              />
            </div>

            <div className="flex items-center justify-center gap-2.5">
              <button type="button" onClick={onPauseToggle} className="btn btn-ghost px-4 py-2.5">
                {paused ? <IconPlay size={14} /> : <IconPause size={14} />}
                {paused ? 'Resume' : 'Pause'}
              </button>
              <button type="button" onClick={onStop} className="btn btn-rec px-5 py-2.5">
                <IconStop size={14} />
                Stop & edit
              </button>
              <button type="button" onClick={onCancel} className="btn btn-ghost px-4 py-2.5 text-ink-400">
                Discard
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
