import { create } from 'zustand';
import { buildZooms, defaultAutoZoom, fallbackClicks, type AutoZoomOptions } from './motion';
import { deleteTake, saveTake } from './persist';
import { TimeMap } from './timemap';
import {
  defaultProject,
  type Cut,
  type ExportSettings,
  type Project,
  type Recording,
  type SpeedRamp,
  type ZoomEvent,
} from './types';
import { clamp, uid } from './util';

type Screen = 'record' | 'edit';

type State = {
  screen: Screen;
  recording: Recording | null;
  project: Project;
  auto: AutoZoomOptions;
  playhead: number;
  playing: boolean;
  selectedZoom: string | null;
  exportSettings: ExportSettings;
  toast: { id: string; text: string; kind: 'ok' | 'err' } | null;
  history: Project[];
  future: Project[];

  timeMap: () => TimeMap;
  outDuration: () => number;

  setScreen: (s: Screen) => void;
  loadRecording: (rec: Recording, project?: Project) => void;
  discard: () => void;
  patch: (p: Partial<Project>, record?: boolean) => void;
  commit: () => void;
  undo: () => void;
  redo: () => void;

  setPlayhead: (t: number) => void;
  setPlaying: (v: boolean) => void;
  select: (id: string | null) => void;

  addZoomAtPlayhead: () => void;
  updateZoom: (id: string, patch: Partial<ZoomEvent>) => void;
  removeZoom: (id: string) => void;
  regenerateZooms: (opts?: Partial<AutoZoomOptions>) => void;
  clearZooms: () => void;

  addCut: (c: Omit<Cut, 'id'>) => void;
  removeCut: (id: string) => void;
  splitSpeedAtPlayhead: (rate: number) => void;
  removeSpeed: (id: string) => void;

  setExport: (p: Partial<ExportSettings>) => void;
  notify: (text: string, kind?: 'ok' | 'err') => void;
};

const HISTORY_LIMIT = 60;

export const useStore = create<State>((set, get) => ({
  screen: 'record',
  recording: null,
  project: defaultProject(),
  auto: defaultAutoZoom,
  playhead: 0,
  playing: false,
  selectedZoom: null,
  exportSettings: { aspect: '16:9', quality: '1080p', format: 'mp4', fps: 30, includeAudio: true },
  toast: null,
  history: [],
  future: [],

  timeMap: () => {
    const { recording, project } = get();
    return new TimeMap(recording?.duration ?? 0, project.trimIn, project.trimOut, project.cuts, project.speeds);
  },
  outDuration: () => get().timeMap().duration,

  setScreen: (screen) => set({ screen }),

  loadRecording: (rec, project) => {
    const base = project ?? defaultProject();
    const next: Project = project
      ? base
      : (() => {
          const { zooms } = buildZooms(rec.motion, rec.cursor, rec.cursorConfidence, rec.duration, get().auto);
          return {
            ...base,
            name: `Recording ${new Date(rec.createdAt).toLocaleString()}`,
            trimOut: rec.duration,
            zooms,
            cursor: rec.cursor,
            clicks: rec.clicks.length ? rec.clicks : fallbackClicks(rec.motion),
          };
        })();
    set({ recording: rec, project: next, screen: 'edit', playhead: 0, playing: false, history: [], future: [], selectedZoom: null });
    void saveTake(rec, next);
  },

  discard: () => {
    const id = get().recording?.id;
    if (id) void deleteTake(id);
    set({ recording: null, project: defaultProject(), screen: 'record', playhead: 0, playing: false, history: [], future: [] });
  },

  patch: (p, record = true) => {
    const { project, history, recording } = get();
    const next = { ...project, ...p };
    set({
      project: next,
      history: record ? [...history, project].slice(-HISTORY_LIMIT) : history,
      future: record ? [] : get().future,
    });
    if (recording) void saveTake(recording, next);
  },

  commit: () => set({ history: [...get().history, get().project].slice(-HISTORY_LIMIT), future: [] }),

  undo: () => {
    const { history, project, future } = get();
    if (!history.length) return;
    const prev = history[history.length - 1];
    set({ project: prev, history: history.slice(0, -1), future: [project, ...future].slice(0, HISTORY_LIMIT) });
  },

  redo: () => {
    const { future, project, history } = get();
    if (!future.length) return;
    set({ project: future[0], future: future.slice(1), history: [...history, project].slice(-HISTORY_LIMIT) });
  },

  setPlayhead: (t) => set({ playhead: clamp(t, 0, get().outDuration()) }),
  setPlaying: (playing) => set({ playing }),
  select: (selectedZoom) => set({ selectedZoom }),

  addZoomAtPlayhead: () => {
    const { project, playhead } = get();
    const src = get().timeMap().outToSrc(playhead);
    const dur = get().recording?.duration ?? 0;
    const z: ZoomEvent = {
      id: uid(),
      start: clamp(src - 0.4, 0, dur),
      end: clamp(src + 2.2, 0, dur),
      x: 0.5,
      y: 0.5,
      scale: 1.7,
      ramp: 0.5,
      ease: 'smooth',
      auto: false,
      follow: false,
    };
    get().patch({ zooms: [...project.zooms, z].sort((a, b) => a.start - b.start) });
    set({ selectedZoom: z.id });
  },

  updateZoom: (id, patchZ) =>
    get().patch({ zooms: get().project.zooms.map((z) => (z.id === id ? { ...z, ...patchZ } : z)) }, false),

  removeZoom: (id) => {
    get().patch({ zooms: get().project.zooms.filter((z) => z.id !== id) });
    if (get().selectedZoom === id) set({ selectedZoom: null });
  },

  regenerateZooms: (opts) => {
    const { recording, auto } = get();
    if (!recording) return;
    const merged = { ...auto, ...opts };
    const { zooms, source } = buildZooms(
      recording.motion,
      recording.cursor,
      recording.cursorConfidence,
      recording.duration,
      merged,
    );
    set({ auto: merged });
    // Hand-made zooms survive a regenerate; only the automatic ones are replaced.
    const manual = get().project.zooms.filter((z) => !z.auto);
    get().patch({ zooms: [...manual, ...zooms].sort((a, b) => a.start - b.start) });
    get().notify(
      `${zooms.length} zoom${zooms.length === 1 ? '' : 's'} from ${source === 'cursor' ? 'the pointer path' : 'screen motion'}`,
    );
  },

  clearZooms: () => get().patch({ zooms: [] }),

  addCut: (c) => {
    if (c.end - c.start < 0.05) return;
    get().patch({ cuts: [...get().project.cuts, { ...c, id: uid() }] });
  },

  removeCut: (id) => get().patch({ cuts: get().project.cuts.filter((c) => c.id !== id) }),

  splitSpeedAtPlayhead: (rate) => {
    const { project, playhead } = get();
    const src = get().timeMap().outToSrc(playhead);
    const dur = get().recording?.duration ?? 0;
    const s: SpeedRamp = { id: uid(), start: clamp(src, 0, dur), end: clamp(src + 3, 0, dur), rate };
    get().patch({ speeds: [...project.speeds, s] });
  },

  removeSpeed: (id) => get().patch({ speeds: get().project.speeds.filter((s) => s.id !== id) }),

  setExport: (p) => set({ exportSettings: { ...get().exportSettings, ...p } }),

  notify: (text, kind = 'ok') => {
    const id = uid();
    set({ toast: { id, text, kind } });
    setTimeout(() => {
      if (get().toast?.id === id) set({ toast: null });
    }, 3200);
  },
}));
