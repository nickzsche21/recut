import {
  ALL_FORMATS,
  AudioBufferSource,
  BlobSource,
  BufferTarget,
  CanvasSource,
  Input,
  Mp4OutputFormat,
  Output,
  QUALITY_HIGH,
  VideoSampleSink,
  AudioBufferSink,
  WebMOutputFormat,
  canEncodeVideo,
  canEncodeAudio,
} from 'mediabunny';
import { renderFrame } from './render';
import { outputSize } from './render';
import { TimeMap } from './timemap';
import type { ExportSettings, Project, Recording } from './types';

export type ExportProgress = {
  phase: 'preparing' | 'audio' | 'video' | 'finalizing' | 'done';
  /** 0..1 */
  progress: number;
  /** Rendered frames per second of wall-clock time. */
  fps?: number;
  message?: string;
};

export type ExportResult = { blob: Blob; filename: string; width: number; height: number; duration: number };

/** The subset of a decoded frame the compositor needs. */
type FrameSample = {
  toCanvasImageSource(): CanvasImageSource;
  displayWidth: number;
  displayHeight: number;
  close(): void;
};
type FrameIter = AsyncGenerator<FrameSample | null, void, unknown>;

const sanitize = (s: string) => s.replace(/[^\w\-. ]+/g, '').trim().replace(/\s+/g, '-') || 'recut';

/** Decodes the whole source audio track into one AudioBuffer. */
async function decodeSourceAudio(blob: Blob): Promise<AudioBuffer | null> {
  const input = new Input({ source: new BlobSource(blob), formats: ALL_FORMATS });
  const track = await input.getPrimaryAudioTrack();
  if (!track) return null;

  const sink = new AudioBufferSink(track);
  const parts: AudioBuffer[] = [];
  let frames = 0;
  let channels = 0;
  for await (const wrapped of sink.buffers()) {
    const b = wrapped.buffer;
    parts.push(b);
    frames += b.length;
    channels = Math.max(channels, b.numberOfChannels);
  }
  if (!parts.length || frames === 0) return null;

  const srcRate = parts[0].sampleRate;
  const ctx = new OfflineAudioContext(channels, frames, srcRate);
  const out = ctx.createBuffer(channels, frames, srcRate);
  let offset = 0;
  for (const b of parts) {
    for (let c = 0; c < channels; c++) {
      const data = b.getChannelData(Math.min(c, b.numberOfChannels - 1));
      out.copyToChannel(data, c, offset);
    }
    offset += b.length;
  }
  return out;
}

/** Rebuilds the audio track under the project's trims, cuts and speed ramps. */
async function buildOutputAudio(source: AudioBuffer, map: TimeMap, gain: number): Promise<AudioBuffer | null> {
  if (map.duration <= 0) return null;
  const rate = source.sampleRate;
  const ctx = new OfflineAudioContext(
    source.numberOfChannels,
    Math.max(1, Math.ceil(map.duration * rate)),
    rate,
  );
  const master = ctx.createGain();
  master.gain.value = gain;
  master.connect(ctx.destination);

  for (const seg of map.segments) {
    const node = ctx.createBufferSource();
    node.buffer = source;
    node.playbackRate.value = seg.rate;
    node.connect(master);
    node.start(seg.outStart, seg.srcStart, seg.srcEnd - seg.srcStart);
  }
  return ctx.startRendering();
}

export async function exportProject(
  rec: Recording,
  project: Project,
  settings: ExportSettings,
  onProgress: (p: ExportProgress) => void,
  signal?: AbortSignal,
): Promise<ExportResult> {
  onProgress({ phase: 'preparing', progress: 0, message: 'Reading the recording' });

  const input = new Input({ source: new BlobSource(rec.blob), formats: ALL_FORMATS });
  const videoTrack = await input.getPrimaryVideoTrack();
  if (!videoTrack) throw new Error('That recording has no video track.');

  const srcW = videoTrack.displayWidth || rec.width;
  const srcH = videoTrack.displayHeight || rec.height;
  const realDuration = await input.computeDuration().catch(() => rec.duration);
  const duration = Number.isFinite(realDuration) && realDuration > 0 ? realDuration : rec.duration;

  const map = new TimeMap(duration, project.trimIn, project.trimOut, project.cuts, project.speeds);
  if (map.duration < 0.05) throw new Error('Nothing left to export — the trim removed the whole recording.');

  const { width, height } = outputSize(settings.aspect, settings.quality, srcW, srcH);
  const fps = settings.format === 'gif' ? Math.min(settings.fps, 20) : settings.fps;
  const frameCount = Math.max(1, Math.round(map.duration * fps));

  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext('2d', { alpha: settings.format === 'gif' });
  if (!ctx) throw new Error('Could not create an offscreen canvas.');

  const bgImage = project.background.kind === 'image' && project.background.imageUrl
    ? await loadImage(project.background.imageUrl).catch(() => null)
    : null;

  const timestamps: number[] = [];
  for (let i = 0; i < frameCount; i++) timestamps.push(map.outToSrc(i / fps));

  const videoSink = new VideoSampleSink(videoTrack);

  // Webcam frames come from a second file, sampled at the same instants.
  let camIter: FrameIter | null = null;
  if (rec.camBlob && project.cam.enabled) {
    try {
      const camInput = new Input({ source: new BlobSource(rec.camBlob), formats: ALL_FORMATS });
      const camTrack = await camInput.getPrimaryVideoTrack();
      if (camTrack) {
        camIter = new VideoSampleSink(camTrack).samplesAtTimestamps(timestamps) as unknown as FrameIter;
      }
    } catch {
      camIter = null; // Webcam is optional garnish; never fail the export for it.
    }
  }

  if (settings.format === 'gif') {
    return exportGif(
      { videoSink, timestamps, camIter, ctx, canvas, project, bgImage, srcW, srcH, width, height, fps, map },
      onProgress,
      signal,
    );
  }

  // --- Container + codec selection -----------------------------------------
  const wantMp4 = settings.format === 'mp4';
  const videoCodec = wantMp4
    ? ((await canEncodeVideo('avc', { width, height })) ? 'avc' : 'vp9')
    : ((await canEncodeVideo('vp9', { width, height })) ? 'vp9' : 'vp8');
  const audioCodec = wantMp4 ? 'aac' : 'opus';

  const useMp4 = wantMp4 && videoCodec === 'avc';
  const output = new Output({
    format: useMp4 ? new Mp4OutputFormat({ fastStart: 'in-memory' }) : new WebMOutputFormat(),
    target: new BufferTarget(),
  });

  const canvasSource = new CanvasSource(canvas, {
    codec: videoCodec,
    quality: QUALITY_HIGH,
    keyFrameInterval: 2,
    sizeChangeBehavior: 'contain',
  });
  output.addVideoTrack(canvasSource, { frameRate: fps });

  // --- Audio ---------------------------------------------------------------
  let audioSource: AudioBufferSource | null = null;
  let outAudio: AudioBuffer | null = null;
  if (settings.includeAudio && rec.hasAudio) {
    onProgress({ phase: 'audio', progress: 0.02, message: 'Rebuilding audio' });
    try {
      const src = await decodeSourceAudio(rec.blob);
      if (src) {
        outAudio = await buildOutputAudio(src, map, project.audioGain);
        if (outAudio && (await canEncodeAudio(audioCodec))) {
          audioSource = new AudioBufferSource({ codec: audioCodec, quality: QUALITY_HIGH });
          output.addAudioTrack(audioSource);
        } else {
          outAudio = null;
        }
      }
    } catch {
      outAudio = null; // Silent export beats no export.
    }
  }

  await output.start();
  if (audioSource && outAudio) await audioSource.add(outAudio);

  // --- Video ---------------------------------------------------------------
  onProgress({ phase: 'video', progress: 0.05, message: 'Rendering frames' });
  const started = performance.now();
  let i = 0;
  const frameDur = 1 / fps;

  for await (const sample of videoSink.samplesAtTimestamps(timestamps)) {
    if (signal?.aborted) {
      await output.cancel();
      throw new DOMException('Export cancelled', 'AbortError');
    }
    const camSample = camIter ? (await camIter.next()).value ?? null : null;

    if (sample) {
      renderFrame(ctx, width, height, project, {
        source: sample.toCanvasImageSource(),
        sourceW: sample.displayWidth,
        sourceH: sample.displayHeight,
        cam: camSample?.toCanvasImageSource() ?? null,
        camW: camSample?.displayWidth,
        camH: camSample?.displayHeight,
        tSrc: timestamps[i] ?? 0,
        bgImage,
      });
      sample.close();
    }
    camSample?.close();

    await canvasSource.add(i * frameDur, frameDur);
    i++;
    if (i % 6 === 0 || i === frameCount) {
      const elapsed = (performance.now() - started) / 1000;
      onProgress({
        phase: 'video',
        progress: 0.05 + 0.9 * (i / frameCount),
        fps: elapsed > 0 ? i / elapsed : undefined,
        message: `Frame ${i} of ${frameCount}`,
      });
    }
  }

  onProgress({ phase: 'finalizing', progress: 0.97, message: 'Writing the file' });
  await output.finalize();
  const buffer = output.target.buffer;
  if (!buffer) throw new Error('The encoder produced no output.');

  const ext = useMp4 ? 'mp4' : 'webm';
  const blob = new Blob([buffer], { type: useMp4 ? 'video/mp4' : 'video/webm' });
  onProgress({ phase: 'done', progress: 1 });
  return { blob, filename: `${sanitize(project.name)}.${ext}`, width, height, duration: map.duration };
}

type GifArgs = {
  videoSink: VideoSampleSink;
  timestamps: number[];
  camIter: FrameIter | null;
  ctx: OffscreenCanvasRenderingContext2D;
  canvas: OffscreenCanvas;
  project: Project;
  bgImage: CanvasImageSource | null;
  srcW: number;
  srcH: number;
  width: number;
  height: number;
  fps: number;
  map: TimeMap;
};

async function exportGif(a: GifArgs, onProgress: (p: ExportProgress) => void, signal?: AbortSignal): Promise<ExportResult> {
  const { GIFEncoder, quantize, applyPalette } = await import('gifenc');
  const gif = GIFEncoder();
  const delay = Math.round(1000 / a.fps);
  const total = a.timestamps.length;
  let i = 0;

  onProgress({ phase: 'video', progress: 0.05, message: 'Rendering GIF frames' });
  for await (const sample of a.videoSink.samplesAtTimestamps(a.timestamps)) {
    if (signal?.aborted) throw new DOMException('Export cancelled', 'AbortError');
    const camSample = a.camIter ? (await a.camIter.next()).value ?? null : null;
    if (sample) {
      renderFrame(a.ctx, a.width, a.height, a.project, {
        source: sample.toCanvasImageSource(),
        sourceW: sample.displayWidth,
        sourceH: sample.displayHeight,
        cam: camSample?.toCanvasImageSource() ?? null,
        camW: camSample?.displayWidth,
        camH: camSample?.displayHeight,
        tSrc: a.timestamps[i] ?? 0,
        bgImage: a.bgImage,
      });
      sample.close();
    }
    camSample?.close();

    const { data } = a.ctx.getImageData(0, 0, a.width, a.height);
    const palette = quantize(data, 256, { format: 'rgb565' });
    const index = applyPalette(data, palette, 'rgb565');
    gif.writeFrame(index, a.width, a.height, { palette, delay });

    i++;
    if (i % 4 === 0 || i === total) {
      onProgress({ phase: 'video', progress: 0.05 + 0.9 * (i / total), message: `Frame ${i} of ${total}` });
    }
    // Yield so the progress bar keeps painting.
    if (i % 8 === 0) await new Promise((r) => setTimeout(r, 0));
  }

  onProgress({ phase: 'finalizing', progress: 0.97, message: 'Writing the GIF' });
  gif.finish();
  const blob = new Blob([gif.bytes() as BlobPart], { type: 'image/gif' });
  onProgress({ phase: 'done', progress: 1 });
  return { blob, filename: `${sanitize(a.project.name)}.gif`, width: a.width, height: a.height, duration: a.map.duration };
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not load the background image'));
    img.src = url;
  });
}
