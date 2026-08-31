import type { MotionSample, Recording } from './types';
import { clamp, uid } from './util';

export type CaptureOptions = {
  micDeviceId?: string | null;
  camDeviceId?: string | null;
  systemAudio: boolean;
  /** Ask the picker to prefer a whole screen rather than a window or tab. */
  preferMonitor: boolean;
  fps: number;
};

export type CaptureHandle = {
  /** The raw screen stream — bind it to a <video> for the live preview. */
  screen: MediaStream;
  cam: MediaStream | null;
  stop: () => Promise<Recording>;
  cancel: () => void;
  pause: () => void;
  resume: () => void;
  /** Wall-clock seconds recorded so far, excluding paused time. */
  elapsed: () => number;
  isPaused: () => boolean;
  /** Latest motion reading, for the live activity meter. */
  peek: () => MotionSample | null;
};

const MIME_CANDIDATES = [
  'video/mp4;codecs=avc1.42E032,mp4a.40.2',
  'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
  'video/webm;codecs=vp9,opus',
  'video/webm;codecs=vp8,opus',
  'video/webm',
];

export function pickMimeType(): string {
  for (const m of MIME_CANDIDATES) {
    if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(m)) return m;
  }
  return '';
}

export function captureSupported() {
  return (
    typeof navigator !== 'undefined' &&
    !!navigator.mediaDevices?.getDisplayMedia &&
    typeof MediaRecorder !== 'undefined'
  );
}

/**
 * Watches the screen stream at a low resolution and reports where the frame is
 * changing. This stands in for a native cursor API — the browser never exposes
 * the pointer over other applications, but the region that changes between
 * frames is reliably where the user is working.
 */
class MotionTracker {
  private readonly video = document.createElement('video');
  private readonly canvas = document.createElement('canvas');
  private readonly ctx: CanvasRenderingContext2D;
  private prev: Uint8Array | null = null;
  private timer: number | null = null;
  private readonly W = 96;
  private readonly H = 54;
  readonly samples: MotionSample[] = [];
  latest: MotionSample | null = null;

  constructor(stream: MediaStream, private clock: () => number) {
    this.canvas.width = this.W;
    this.canvas.height = this.H;
    const ctx = this.canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('2D canvas unavailable');
    this.ctx = ctx;
    this.video.srcObject = stream;
    this.video.muted = true;
    this.video.playsInline = true;
    void this.video.play().catch(() => {});
  }

  start() {
    if (this.timer !== null) return;
    this.timer = window.setInterval(() => this.tick(), 100);
  }

  stop() {
    if (this.timer !== null) window.clearInterval(this.timer);
    this.timer = null;
    this.video.srcObject = null;
  }

  private tick() {
    if (this.video.readyState < 2 || this.video.videoWidth === 0) return;
    const { W, H } = this;
    this.ctx.drawImage(this.video, 0, 0, W, H);
    const data = this.ctx.getImageData(0, 0, W, H).data;

    const lum = new Uint8Array(W * H);
    for (let i = 0, p = 0; i < lum.length; i++, p += 4) {
      lum[i] = (data[p] * 77 + data[p + 1] * 151 + data[p + 2] * 28) >> 8;
    }

    const prev = this.prev;
    this.prev = lum;
    if (!prev) return;

    // Weighted centroid of the pixels that changed.
    let sum = 0;
    let sx = 0;
    let sy = 0;
    let hits = 0;
    const diffs = new Uint8Array(W * H);
    for (let i = 0; i < lum.length; i++) {
      const d = Math.abs(lum[i] - prev[i]);
      if (d < 14) continue;
      const w = Math.min(d, 96);
      diffs[i] = w;
      sum += w;
      sx += (i % W) * w;
      sy += ((i / W) | 0) * w;
      hits++;
    }

    const t = this.clock();
    if (sum < 1 || hits < 3) {
      const s: MotionSample = { t, x: 0.5, y: 0.5, energy: 0, spread: 1 };
      this.samples.push(s);
      this.latest = s;
      return;
    }

    const cx = sx / sum;
    const cy = sy / sum;

    // Spread: RMS distance of the changed pixels from that centroid, in
    // normalised units, so a pinpoint edit scores near 0 and a scroll near 1.
    let varSum = 0;
    for (let i = 0; i < diffs.length; i++) {
      const w = diffs[i];
      if (!w) continue;
      const dx = ((i % W) - cx) / W;
      const dy = (((i / W) | 0) - cy) / H;
      varSum += w * (dx * dx + dy * dy);
    }
    const spread = clamp(Math.sqrt(varSum / sum) * 2.6, 0, 1);
    const energy = clamp(sum / (lum.length * 26), 0, 1);

    const s: MotionSample = { t, x: cx / W, y: cy / H, energy, spread };
    this.samples.push(s);
    this.latest = s;
  }
}

export async function startCapture(opts: CaptureOptions): Promise<CaptureHandle> {
  if (!captureSupported()) {
    throw new Error('This browser cannot capture the screen. Use Chrome, Edge, or Arc on desktop.');
  }

  const screen = await navigator.mediaDevices.getDisplayMedia({
    video: {
      frameRate: { ideal: opts.fps, max: 60 },
      // Without this the pointer may not be composited into the stream at all,
      // and pointer tracking has nothing to find.
      cursor: 'always',
      // Chrome honours these as hints for the picker's default selection.
      ...(opts.preferMonitor ? { displaySurface: 'monitor' } : {}),
    } as MediaTrackConstraints,
    audio: opts.systemAudio,
  });

  let mic: MediaStream | null = null;
  if (opts.micDeviceId) {
    try {
      mic = await navigator.mediaDevices.getUserMedia({
        audio: {
          deviceId: { exact: opts.micDeviceId },
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
    } catch {
      mic = null; // Recording without a mic beats failing outright.
    }
  }

  let cam: MediaStream | null = null;
  if (opts.camDeviceId) {
    try {
      cam = await navigator.mediaDevices.getUserMedia({
        video: { deviceId: { exact: opts.camDeviceId }, width: { ideal: 1280 }, height: { ideal: 720 } },
      });
    } catch {
      cam = null;
    }
  }

  // Mix system audio and mic into one track so the recording stays a single file.
  let audioCtx: AudioContext | null = null;
  const sysTracks = screen.getAudioTracks();
  const micTracks = mic?.getAudioTracks() ?? [];
  let mixedAudio: MediaStreamTrack | null = null;

  if (sysTracks.length && micTracks.length) {
    audioCtx = new AudioContext();
    const dest = audioCtx.createMediaStreamDestination();
    const sysGain = audioCtx.createGain();
    sysGain.gain.value = 0.85;
    audioCtx.createMediaStreamSource(new MediaStream(sysTracks)).connect(sysGain).connect(dest);
    audioCtx.createMediaStreamSource(new MediaStream(micTracks)).connect(dest);
    mixedAudio = dest.stream.getAudioTracks()[0] ?? null;
  } else {
    mixedAudio = sysTracks[0] ?? micTracks[0] ?? null;
  }

  const recStream = new MediaStream([...screen.getVideoTracks(), ...(mixedAudio ? [mixedAudio] : [])]);
  const mimeType = pickMimeType();
  const recorder = new MediaRecorder(recStream, {
    mimeType: mimeType || undefined,
    videoBitsPerSecond: 12_000_000,
    audioBitsPerSecond: 160_000,
  });

  const chunks: Blob[] = [];
  recorder.ondataavailable = (e) => {
    if (e.data.size > 0) chunks.push(e.data);
  };

  let camRecorder: MediaRecorder | null = null;
  const camChunks: Blob[] = [];
  if (cam) {
    camRecorder = new MediaRecorder(cam, { mimeType: mimeType || undefined, videoBitsPerSecond: 2_500_000 });
    camRecorder.ondataavailable = (e) => {
      if (e.data.size > 0) camChunks.push(e.data);
    };
  }

  // Wall clock that excludes paused time, so motion timestamps line up with the file.
  let startedAt = performance.now();
  let accumulated = 0;
  let paused = false;
  const elapsed = () => (paused ? accumulated : accumulated + (performance.now() - startedAt) / 1000);

  const tracker = new MotionTracker(screen, elapsed);

  recorder.start(1000);
  camRecorder?.start(1000);
  tracker.start();

  let settled = false;
  const cleanup = () => {
    tracker.stop();
    for (const t of screen.getTracks()) t.stop();
    for (const t of mic?.getTracks() ?? []) t.stop();
    for (const t of cam?.getTracks() ?? []) t.stop();
    void audioCtx?.close().catch(() => {});
  };

  const stopRecorder = (r: MediaRecorder) =>
    new Promise<void>((resolve) => {
      if (r.state === 'inactive') return resolve();
      r.onstop = () => resolve();
      r.stop();
    });

  const handle: CaptureHandle = {
    screen,
    cam,
    elapsed,
    isPaused: () => paused,
    peek: () => tracker.latest,
    pause: () => {
      if (paused || recorder.state !== 'recording') return;
      accumulated += (performance.now() - startedAt) / 1000;
      paused = true;
      recorder.pause();
      camRecorder?.pause();
    },
    resume: () => {
      if (!paused) return;
      startedAt = performance.now();
      paused = false;
      recorder.resume();
      camRecorder?.resume();
    },
    cancel: () => {
      if (settled) return;
      settled = true;
      try {
        recorder.stop();
        camRecorder?.stop();
      } catch {
        /* already stopped */
      }
      cleanup();
    },
    stop: async () => {
      if (settled) throw new Error('Recording already finished');
      settled = true;
      const duration = elapsed();
      const track = screen.getVideoTracks()[0];
      const settings = track?.getSettings() ?? {};

      await Promise.all([stopRecorder(recorder), camRecorder ? stopRecorder(camRecorder) : Promise.resolve()]);
      const motion = tracker.samples.slice();
      cleanup();

      const type = recorder.mimeType || mimeType || 'video/webm';
      const blob = new Blob(chunks, { type });
      if (blob.size === 0) throw new Error('Nothing was captured. The screen share may have been denied.');

      return {
        id: uid(),
        createdAt: Date.now(),
        blob,
        mimeType: type,
        width: settings.width ?? 1920,
        height: settings.height ?? 1080,
        duration,
        hasAudio: !!mixedAudio,
        camBlob: camChunks.length ? new Blob(camChunks, { type }) : undefined,
        // Live samples only feed the on-screen meter. The track that edits are
        // built from comes from the offline pass, because this tab is throttled
        // for most of a real recording.
        motion,
        cursor: [],
        cursorConfidence: 0,
        clicks: [],
        displaySurface: (settings as { displaySurface?: string }).displaySurface,
      };
    },
  };

  // The browser's own "Stop sharing" bar ends the track — surface that as a stop.
  screen.getVideoTracks()[0]?.addEventListener('ended', () => {
    window.dispatchEvent(new CustomEvent('recut:share-ended'));
  });

  return handle;
}

export async function listDevices() {
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    return {
      mics: devices.filter((d) => d.kind === 'audioinput'),
      cams: devices.filter((d) => d.kind === 'videoinput'),
    };
  } catch {
    return { mics: [], cams: [] };
  }
}

/** Prompts once so device labels become readable in the pickers. */
export async function primeDevicePermissions() {
  try {
    const s = await navigator.mediaDevices.getUserMedia({ audio: true, video: true });
    for (const t of s.getTracks()) t.stop();
    return true;
  } catch {
    return false;
  }
}
