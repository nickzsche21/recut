<h1 align="center">Recut</h1>

<p align="center"><strong>Screen recording that edits itself — in a browser tab.</strong></p>

<p align="center">
  Hit record. Recut watches where the action is, lays down the zooms for you, and hands back a
  framed, wallpapered demo. No install, no native helpers, no upload.
</p>

<p align="center">
  <a href="#quick-start">Quick start</a> ·
  <a href="#how-the-auto-zoom-works">How auto-zoom works</a> ·
  <a href="#architecture">Architecture</a> ·
  <a href="#limits">Limits</a>
</p>

---

## Why this exists

The polished-screen-demo category (Screen Studio, Cap, OpenScreen) is owned by native desktop
apps. They are excellent, and they are also a lot of machinery: platform capture backends,
bundled FFmpeg, GPU compositor addons, code signing, a download, and an OS permission dialog
before you record a single frame. When any link in that chain breaks, you get nothing.

Recut takes the other route. Everything — capture, analysis, compositing, H.264 encoding —
runs in a browser tab using APIs that shipped years ago. You open a URL and you are recording.

**Nothing leaves your machine.** There is no backend. The recording never travels anywhere; it
lives in the tab and in IndexedDB until you delete it.

## Features

**Recording**
- Whole screen, a window, or a browser tab
- Microphone and system audio, mixed into one track through Web Audio
- Webcam captured as a separate track, so you can restyle the overlay after the fact
- **Live composited preview** — the wallpaper, framing and an auto-zoom that follows you, visible
  while you record rather than as a surprise after you stop
- Countdown, pause/resume, and a live activity meter

**Editing**
- **Pointer tracking** — the mouse is recovered from the captured pixels, then highlighted with a
  glow, rippled on clicks, and used to aim the zooms
- **Auto-zoom** — zooms placed where the pointer settles, and set to *follow* it as you work
- Manual zoom keyframes: drag to move, drag the edges to retime, click the preview to set focus
- Magnification, ramp length, and easing curve per zoom (smooth / snap / linear)
- Trim, cut ranges, and per-range speed ramps on one timeline
- 12 gradient wallpapers, solid colours, or your own image with adjustable blur
- Frame padding, corner radius, shadow, edge light, vignette
- Webcam overlay: circle / rounded / square, any corner, resizable, mirrored
- Spotlight dimming and interaction ripples
- Undo/redo, keyboard shortcuts, autosave to IndexedDB

**Export**
- **MP4 (H.264)** through WebCodecs — hardware encoded, roughly 4× faster than realtime
- WebM (VP9) and GIF
- 16:9, 9:16, 1:1, or the source aspect, at 720p / 1080p / 1440p / 4K, 24 / 30 / 60 fps
- Audio rebuilt through an `OfflineAudioContext` so cuts and speed ramps stay in sync

## Quick start

```bash
npm install
npm run dev
```

Open the URL it prints, in a Chromium desktop browser.

```bash
npm run build      # type-check + production bundle into dist/
npm run typecheck  # types only
```

## How the auto-zoom works

A browser cannot see your cursor over other applications — there is no API for it, and there
shouldn't be. Native tools read the global pointer position; Recut can't, so it recovers it from
the pixels instead.

### Everything is analysed after the recording, never during it

This is not a performance choice, it is a correctness one. A tab that is capturing your screen is
by definition a tab you have switched away from — you are demoing something else. Chrome then
throttles that tab's timers to roughly 1 Hz and freezes `requestAnimationFrame` outright. Any
sampling loop running live collects almost nothing for exactly the span that matters.

So the analysis pass reads the finished file back through the same hardware decoder the exporter
uses, at 15 fps and 480×270, and runs at roughly 15× realtime.

### Finding the pointer

Moving a mouse leaves a signature. The pointer is erased from where it was and painted where it
now is, producing one or two small compact blobs of change and nothing else. Connected components
over the changed pixels finds them; the blob sitting on the previous position is the erasure, so
the other one is the pointer. Gaps — frames busy enough to swallow it — are interpolated.

On the test fixture this recovers the path with a mean error of **1.4% of frame width** across
**94%** of frames.

A click is a separate signal: the pointer parks, and something repaints right next to it. That is
detected against the *last known* pointer position rather than the current frame's, because
clicking repaints the control underneath the pointer and merges it into a much larger blob —
so the frame a click lands on is precisely the frame pointer detection tends to miss.

### Placing the zooms

Where the pointer dwells is where the work is. A dwell is a maximal span whose positions stay
inside a small box; its tightness sets the magnification. Each zoom is marked `follow`, so it
tracks the pointer on a leash rather than freezing on one point — unrestrained following swings
the frame on every flick of the mouse and reads as a wobble.

### When it doesn't work, it says so

Every take carries a **Diagnostics** panel and, when something went wrong, a banner naming the
cause in plain language: you shared a browser tab (Chrome does not draw the cursor into a shared
tab, so there is nothing to track), too much of the screen was moving, the pointer never settled,
or analysis failed outright. `Copy diagnostics` puts the raw numbers on the clipboard.

Analysis failure never costs the take. The footage is the part that cannot be recreated, so the
editor opens regardless and you can still trim, style, export and place zooms by hand.

### When the pointer can't be found

Heavy animation, video playback, or a theme the detector can't pick a pointer out of. Recut falls
back to raw motion analysis, where each frame contributes two numbers:

- **energy** — how much of the frame moved
- **spread** — the RMS distance of the changed pixels from their own centroid

Those two separate the cases that matter. Typing in a field, clicking through a menu, editing one
panel: high energy, low spread — the centroid is where you are working. Scrolling, switching
windows, playing video: high energy, high spread — nothing worth magnifying.

A zoom is emitted where energy stays above a threshold *and* spread stays below one for longer
than a minimum hold. Short gaps are bridged so a pause mid-task doesn't split one zoom in two,
and the focal point is the median of the smoothed centroids.

**Both thresholds are derived from each recording's own distribution, not fixed constants.** This
is the part that matters. Typing in an editor moves a few hundred pixels; a dashboard repaint
moves tens of thousands. Any absolute threshold that suits one silently detects nothing in the
other — an early build of this shipped with constants tuned against a synthetic test clip and
found exactly zero zooms on real screen activity. So the idle floor is a fraction of the take's
typical energy, the energy gate only has to clear that floor, and spread does the real
discriminating, since scrolling and typing carry similar energy but only one is localised. The
spread gate is capped, which is what stops a recording of a video playing — no concentrated
activity anywhere — from having its gate stretched until everything qualifies.

Sensitivity, maximum magnification, and minimum hold are all live in the inspector; redetecting
replaces the automatic zooms and leaves any you made by hand alone.

## Architecture

```
src/
  lib/
    capture.ts      getDisplayMedia + MediaRecorder, audio mixing
    analyze.ts      offline pass: pointer tracking, click detection, motion track
    motion.ts       pointer dwells (or motion) -> zoom events, adaptive thresholds
    timemap.ts      source time <-> output time under trim, cuts and speed ramps
    render.ts       the canvas compositor — one pure function per frame
    exporter.ts     mediabunny: hardware decode -> composite -> hardware encode
    persist.ts      IndexedDB take storage
    store.ts        zustand state, undo/redo
  ui/               recorder, live preview, editor, timeline, inspector, export dialog
```

Two decisions carry most of the weight:

**`render.ts` is one pure function.** `renderFrame(ctx, w, h, project, frame)` has no idea
whether it is drawing a 60 fps preview or frame 1,847 of an export. The preview and the exported
file cannot drift, because there is only one implementation.

**Export never seeks.** Seeking a video element per frame costs 10–30 ms and would make a
one-minute export take a minute. Instead `VideoSampleSink.samplesAtTimestamps()` decodes
sequentially in hardware and hands back frames in order, which is why export runs faster than
realtime.

`TimeMap` flattens trim, cuts and speed ramps into a list of segments and maps between source and
output time in both directions. Playback, the timeline, the compositor and the audio rebuild all
read from that one structure, so they can't disagree about where a cut lands.

The encoder bundle is ~135 KB gzipped and dynamically imported, so it never touches first paint.
The app loads in about 90 KB.

## Limits

Worth knowing before you rely on it:

- **Chromium desktop only.** `getDisplayMedia` and WebCodecs. Safari and Firefox will not work.
- **Share a window or a screen, not a tab.** Chrome does not composite the mouse cursor into a
  shared browser tab, so pointer tracking, cursor highlighting and click ripples all need Window
  or Entire Screen.
- **System audio needs a tab or window share.** Chrome does not offer system audio when you pick
  a whole monitor on macOS. Share a tab or a window if you need it.
- **macOS still needs the OS permission.** Grant your browser Screen Recording under
  System Settings → Privacy & Security, once.
- **The pointer is inferred, not measured.** It is recovered from pixel change, not read from an
  API. It is good, not perfect, and it degrades on busy or heavily animated screens — where it
  gives up, Recut says so in the inspector and falls back to motion. Every zoom stays editable and
  the whole set is one click from being regenerated.
- **Long recordings are memory-bound.** Everything lives in the tab. Past roughly 20 minutes at
  4K you should expect pressure.
- **GIF gets large fast.** Under about 15 seconds at 720p.

## Prior art

Screen Studio defined this category and OpenScreen is the open-source desktop entry in it. Recut
shares no code with either — it is an independent implementation aimed at a different constraint:
zero install, and a cursor API that doesn't exist.

## Licence

MIT — see [LICENSE](./LICENSE).
