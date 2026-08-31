import { useRef } from 'react';
import { GRADIENTS, gradientCss } from '../lib/backgrounds';
import { useStore } from '../lib/store';
import type { AspectId, CamShape, Corner, Ease } from '../lib/types';
import { formatTime } from '../lib/util';
import { DiagnosticsPanel } from './Diagnostics';
import { IconSparkle, IconTrash } from './Icons';
import { Section, Segmented, Slider, Toggle } from './bits';

const LOOKS = [
  { id: 'ember', name: 'Ember', bg: 'ember', frame: { padding: 0.07, radius: 14, shadow: 0.6, border: 0.35, vignette: 0.25 } },
  { id: 'clean', name: 'Clean', bg: 'paper', frame: { padding: 0.05, radius: 10, shadow: 0.35, border: 0.15, vignette: 0.08 } },
  { id: 'studio', name: 'Studio', bg: 'graphite', frame: { padding: 0.09, radius: 18, shadow: 0.8, border: 0.45, vignette: 0.4 } },
  { id: 'edge', name: 'Edge', bg: 'neon', frame: { padding: 0.03, radius: 6, shadow: 0.3, border: 0.6, vignette: 0.15 } },
] as const;

export default function Inspector() {
  const project = useStore((s) => s.project);
  const rec = useStore((s) => s.recording);
  const patch = useStore((s) => s.patch);
  const commit = useStore((s) => s.commit);
  const auto = useStore((s) => s.auto);
  const regenerate = useStore((s) => s.regenerateZooms);
  const clearZooms = useStore((s) => s.clearZooms);
  const selected = useStore((s) => s.selectedZoom);
  const updateZoom = useStore((s) => s.updateZoom);
  const removeZoom = useStore((s) => s.removeZoom);
  const exportSettings = useStore((s) => s.exportSettings);
  const setExport = useStore((s) => s.setExport);
  const fileRef = useRef<HTMLInputElement>(null);

  const zoom = project.zooms.find((z) => z.id === selected);
  const autoCount = project.zooms.filter((z) => z.auto).length;

  const live = (p: Parameters<typeof patch>[0]) => patch(p, false);

  return (
    <aside className="w-[300px] shrink-0 border-l border-ink-800 bg-ink-900/40 overflow-y-auto">
      <Section title="Look">
        <div className="grid grid-cols-4 gap-1.5">
          {LOOKS.map((l) => (
            <button
              key={l.id}
              type="button"
              onClick={() =>
                patch({
                  background: { ...project.background, kind: 'gradient', preset: l.bg },
                  frame: { ...l.frame },
                })
              }
              className="group"
            >
              <span
                className="swatch block h-10 w-full mb-1"
                style={{ background: gradientCss(GRADIENTS.find((g) => g.id === l.bg) ?? GRADIENTS[0]) }}
              />
              <span className="text-[10px] text-ink-400 group-hover:text-ink-200 transition-colors">{l.name}</span>
            </button>
          ))}
        </div>
      </Section>

      <Section title="Canvas">
        <Segmented<AspectId>
          value={exportSettings.aspect}
          onChange={(aspect) => setExport({ aspect })}
          className="w-full [&>button]:flex-1"
          options={[
            { value: '16:9', label: '16:9' },
            { value: '9:16', label: '9:16' },
            { value: '1:1', label: '1:1' },
            { value: 'source', label: 'Raw', title: 'Match the source dimensions' },
          ]}
        />
      </Section>

      <Section title="Background">
        <div className="grid grid-cols-6 gap-1.5">
          {GRADIENTS.map((g) => (
            <button
              key={g.id}
              type="button"
              title={g.name}
              data-active={project.background.kind === 'gradient' && project.background.preset === g.id}
              onClick={() => patch({ background: { ...project.background, kind: 'gradient', preset: g.id } })}
              className="swatch h-8"
              style={{ background: gradientCss(g) }}
            />
          ))}
        </div>

        <div className="flex items-center gap-2 pt-1">
          <label className="flex items-center gap-1.5 flex-1">
            <input
              type="color"
              value={project.background.color}
              onChange={(e) => patch({ background: { ...project.background, kind: 'solid', color: e.target.value } })}
              className="w-7 h-7 rounded-lg bg-transparent border border-ink-700 cursor-pointer p-0.5"
            />
            <span className="text-[11px] text-ink-400">Solid</span>
          </label>
          <button type="button" onClick={() => fileRef.current?.click()} className="btn btn-ghost py-1.5 text-[11px]">
            Image
          </button>
          <button
            type="button"
            onClick={() => patch({ background: { ...project.background, kind: 'none' } })}
            className={`btn py-1.5 text-[11px] ${project.background.kind === 'none' ? 'btn-solid' : 'btn-ghost'}`}
            title="Transparent — exports as WebM with alpha where supported"
          >
            None
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (!f) return;
              patch({
                background: { ...project.background, kind: 'image', imageUrl: URL.createObjectURL(f) },
              });
            }}
          />
        </div>

        {project.background.kind === 'image' && (
          <Slider
            label="Blur"
            value={project.background.blur}
            min={0}
            max={40}
            step={1}
            onChange={(blur) => live({ background: { ...project.background, blur } })}
            onCommit={commit}
            format={(v) => `${v.toFixed(0)}px`}
          />
        )}
      </Section>

      <Section title="Frame">
        <Slider
          label="Padding"
          value={project.frame.padding}
          min={0}
          max={0.2}
          onChange={(padding) => live({ frame: { ...project.frame, padding } })}
          onCommit={commit}
          format={(v) => `${(v * 100).toFixed(0)}%`}
        />
        <Slider
          label="Corner radius"
          value={project.frame.radius}
          min={0}
          max={40}
          step={1}
          onChange={(radius) => live({ frame: { ...project.frame, radius } })}
          onCommit={commit}
          format={(v) => `${v.toFixed(0)}`}
        />
        <Slider
          label="Shadow"
          value={project.frame.shadow}
          min={0}
          max={1}
          onChange={(shadow) => live({ frame: { ...project.frame, shadow } })}
          onCommit={commit}
          format={(v) => `${(v * 100).toFixed(0)}%`}
        />
        <Slider
          label="Edge light"
          value={project.frame.border}
          min={0}
          max={1}
          onChange={(border) => live({ frame: { ...project.frame, border } })}
          onCommit={commit}
          format={(v) => `${(v * 100).toFixed(0)}%`}
        />
        <Slider
          label="Vignette"
          value={project.frame.vignette}
          min={0}
          max={1}
          onChange={(vignette) => live({ frame: { ...project.frame, vignette } })}
          onCommit={commit}
          format={(v) => `${(v * 100).toFixed(0)}%`}
        />
      </Section>

      <Section
        title="Auto-zoom"
        action={
          <button type="button" onClick={() => regenerate()} className="btn btn-ghost py-1 px-2 text-[11px]">
            <IconSparkle size={12} />
            Redetect
          </button>
        }
      >
        <p className="text-[11px] text-ink-400 leading-relaxed -mt-1">
          {autoCount} automatic {autoCount === 1 ? 'zoom' : 'zooms'} from{' '}
          {rec && rec.cursorConfidence > 0.25 ? 'where your pointer settled' : 'screen motion'}.
        </p>
        <Slider
          label="Sensitivity"
          value={auto.sensitivity}
          min={0}
          max={1}
          onChange={(v) => regenerate({ sensitivity: v })}
          format={(v) => `${(v * 100).toFixed(0)}%`}
        />
        <Slider
          label="Max magnification"
          value={auto.maxScale}
          min={1.2}
          max={3.5}
          step={0.1}
          onChange={(v) => regenerate({ maxScale: v })}
          format={(v) => `${v.toFixed(1)}×`}
        />
        <Slider
          label="Minimum hold"
          value={auto.minHold}
          min={0.4}
          max={4}
          step={0.1}
          onChange={(v) => regenerate({ minHold: v })}
          format={(v) => `${v.toFixed(1)}s`}
        />
        <button type="button" onClick={clearZooms} className="btn btn-ghost w-full py-1.5 text-[11px] text-ink-400">
          Remove every zoom
        </button>
      </Section>

      {zoom && (
        <Section
          title="Selected zoom"
          action={
            <button
              type="button"
              onClick={() => removeZoom(zoom.id)}
              className="p-1 rounded-md text-ink-500 hover:text-rec-400 hover:bg-ink-800"
              title="Delete (Backspace)"
            >
              <IconTrash size={13} />
            </button>
          }
        >
          <div className="text-[11px] font-mono text-ink-400">
            {formatTime(zoom.start)} → {formatTime(zoom.end)} · {zoom.auto ? 'auto' : 'manual'}
          </div>
          <Slider
            label="Magnification"
            value={zoom.scale}
            min={1}
            max={4}
            step={0.05}
            onChange={(scale) => updateZoom(zoom.id, { scale })}
            onCommit={commit}
            format={(v) => `${v.toFixed(2)}×`}
          />
          <Slider
            label="Ramp"
            value={zoom.ramp}
            min={0.1}
            max={1.6}
            step={0.05}
            onChange={(ramp) => updateZoom(zoom.id, { ramp })}
            onCommit={commit}
            format={(v) => `${v.toFixed(2)}s`}
          />
          <div>
            <span className="field-label mb-1 block">Curve</span>
            <Segmented<Ease>
              value={zoom.ease}
              onChange={(ease) => {
                updateZoom(zoom.id, { ease });
                commit();
              }}
              className="w-full [&>button]:flex-1"
              options={[
                { value: 'smooth', label: 'Smooth' },
                { value: 'snap', label: 'Snap' },
                { value: 'linear', label: 'Linear' },
              ]}
            />
          </div>
          <Toggle
            label="Follow the pointer"
            checked={zoom.follow}
            onChange={(follow) => {
              updateZoom(zoom.id, { follow });
              commit();
            }}
          />
          <Slider
            label="Focus X"
            value={zoom.x}
            min={0}
            max={1}
            onChange={(x) => updateZoom(zoom.id, { x })}
            onCommit={commit}
            format={(v) => `${(v * 100).toFixed(0)}%`}
          />
          <Slider
            label="Focus Y"
            value={zoom.y}
            min={0}
            max={1}
            onChange={(y) => updateZoom(zoom.id, { y })}
            onCommit={commit}
            format={(v) => `${(v * 100).toFixed(0)}%`}
          />
        </Section>
      )}

      {rec?.camBlob && (
        <Section title="Webcam">
          <Toggle
            label="Show webcam"
            checked={project.cam.enabled}
            onChange={(enabled) => patch({ cam: { ...project.cam, enabled } })}
          />
          {project.cam.enabled && (
            <>
              <Segmented<CamShape>
                value={project.cam.shape}
                onChange={(shape) => patch({ cam: { ...project.cam, shape } })}
                className="w-full [&>button]:flex-1"
                options={[
                  { value: 'circle', label: 'Circle' },
                  { value: 'rounded', label: 'Rounded' },
                  { value: 'square', label: 'Square' },
                ]}
              />
              <div>
                <span className="field-label mb-1 block">Corner</span>
                <div className="grid grid-cols-2 gap-1 w-20">
                  {(['tl', 'tr', 'bl', 'br'] as Corner[]).map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => patch({ cam: { ...project.cam, corner: c } })}
                      className={`h-6 rounded-md border transition-colors ${
                        project.cam.corner === c
                          ? 'bg-ink-600 border-ink-400'
                          : 'bg-ink-850 border-ink-700 hover:border-ink-600'
                      }`}
                    />
                  ))}
                </div>
              </div>
              <Slider
                label="Size"
                value={project.cam.size}
                min={0.1}
                max={0.45}
                onChange={(size) => live({ cam: { ...project.cam, size } })}
                onCommit={commit}
                format={(v) => `${(v * 100).toFixed(0)}%`}
              />
              <Toggle
                label="Mirror"
                checked={project.cam.mirror}
                onChange={(mirror) => patch({ cam: { ...project.cam, mirror } })}
              />
            </>
          )}
        </Section>
      )}

      <Section title="Pointer">
        {rec && rec.cursorConfidence > 0 ? (
          <p className="text-[11px] text-ink-400 leading-relaxed -mt-1">
            Pointer tracked across {(rec.cursorConfidence * 100).toFixed(0)}% of the recording.
            Zooms marked <span className="text-accent-400">follow</span> track it as it moves.
          </p>
        ) : (
          <p className="text-[11px] text-ink-500 leading-relaxed -mt-1">
            The pointer couldn't be picked out of this recording, so zooms were placed from screen
            motion instead. Heavy animation or video playback usually causes this.
          </p>
        )}
        <Slider
          label="Highlight"
          value={project.cursorFx.highlight}
          min={0}
          max={1}
          onChange={(highlight) => live({ cursorFx: { ...project.cursorFx, highlight } })}
          onCommit={commit}
          format={(v) => (v === 0 ? 'Off' : `${(v * 100).toFixed(0)}%`)}
        />
        <Slider
          label="Highlight size"
          value={project.cursorFx.highlightSize}
          min={0.02}
          max={0.16}
          step={0.005}
          onChange={(highlightSize) => live({ cursorFx: { ...project.cursorFx, highlightSize } })}
          onCommit={commit}
          format={(v) => `${(v * 100).toFixed(0)}%`}
        />
        <Slider
          label="Path smoothing"
          value={project.cursorFx.smoothing}
          min={0}
          max={1}
          onChange={(smoothing) => live({ cursorFx: { ...project.cursorFx, smoothing } })}
          onCommit={commit}
          format={(v) => (v === 0 ? 'Raw' : `${(v * 100).toFixed(0)}%`)}
        />
        <Toggle
          label="Click ripples"
          checked={project.cursorFx.ripples}
          onChange={(ripples) => patch({ cursorFx: { ...project.cursorFx, ripples } })}
        />
        <p className="text-[11px] text-ink-500 leading-relaxed">
          {project.clicks.length} click{project.clicks.length === 1 ? '' : 's'} detected.
        </p>
      </Section>

      <Section title="Diagnostics">
        <DiagnosticsPanel />
      </Section>

      <Section title="Polish">
        <Slider
          label="Spotlight"
          value={project.spotlight}
          min={0}
          max={1}
          onChange={(spotlight) => live({ spotlight })}
          onCommit={commit}
          format={(v) => (v === 0 ? 'Off' : `${(v * 100).toFixed(0)}%`)}
        />
        <p className="text-[11px] text-ink-500 -mt-1 leading-relaxed">
          Darkens everything outside the zoom focus while a zoom is held.
        </p>
        {rec?.hasAudio && (
          <Slider
            label="Audio level"
            value={project.audioGain}
            min={0}
            max={1.5}
            onChange={(audioGain) => live({ audioGain })}
            onCommit={commit}
            format={(v) => `${(v * 100).toFixed(0)}%`}
          />
        )}
      </Section>
    </aside>
  );
}
