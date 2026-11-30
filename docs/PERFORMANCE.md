# Player performance

The player composites several animated surfaces at once. This note records what
each one costs, what was measured, and what is still unmeasured.

## What a player frame is made of

| Layer                              | Where                                   | Cadence before | Cadence now                  |
| ---------------------------------- | --------------------------------------- | -------------- | ---------------------------- |
| Album-colour warp (WebGL)          | `engine/kawarpEngine.ts`                | 30 fps, fixed  | display, or half in balanced |
| Ambient background (worker canvas) | `hooks/useAmbientWorker.ts`             | 30 fps         | 30 fps                       |
| Lyrics canvas                      | `lyrics/canvas/lyricsCanvasRenderer.ts` | on demand      | on demand                    |
| Edge blur bands over the lyrics    | `player/ui/CanvasLyricsView.tsx`        | full visuals   | 56/72 px, masked             |
| Notch glass (`backdrop-blur-2px`)  | `shared/ui/Notch.tsx`                   | full visuals   | static fill                  |
| Page cover backdrop (`blur(56px)`) | `navigation/ui/PageCoverBackdrop.tsx`   | static image   | static image                 |

Only the warp actually stepped at 30 fps, but it is the largest moving surface
on screen, so it is the one that made playback read as "30 fps" while the lyrics
and the UI ran at the display rate. Full visuals now draw every refresh, and the
balanced mode draws half of the display rate: 30 on a 60 Hz panel, 60 on 120 Hz,
72 on 144 Hz, 100 on 200 Hz. Half is still the cheaper cadence, but it stays in
step with the refresh instead of beating against it.

The rate is measured rather than assumed, because the browser exposes no
refresh-rate API. `hooks/useDisplayRefreshRate.ts` samples rAF once per session
for 500 ms, takes the fastest sustained interval (a single hitch must not halve
the estimate), and snaps the result to the panel it belongs to (59.94 → 60,
143.6 → 144, 199.4 → 200). An unusual panel keeps its measured rate. Until the
sample lands — or while the page is hidden, where rAF is throttled — the 60 Hz
fallback applies.

Frame pacing is not "wait a whole interval": on a 144 Hz display a 16.7 ms
interval falls between two and three refresh slots and a whole-interval wait
lands on 48 fps (`isFrameDue`, tested in `kawarpPacing.test.ts`).

## Route changes

Measured on the production web build (headless Chromium, 1440×900, guest
content) with a long-animation-frame observer plus a DevTools timeline trace:
click to the first presented frame of the new route is 25–28 ms, no frame in
the window passed 50 ms, and the trace totals ~5 ms of layout against ~24 ms of
script. The script is React re-rendering the shell and revealing the page's
deferred Activity work, not a data refetch.

What still read as lag was presentation. Both kept pages replayed the 200 ms
`page-enter` animation every time `Activity` showed them, because leaving
`display: none` restarts CSS animations. The incoming page therefore painted at
opacity 0 for its first two or three frames and only reached opacity 1 at
~220 ms after the click. Kept pages now switch with no entry animation — they
are already mounted and current — while routes that actually mount keep the
rise and fade, where it covers the first paint instead of delaying it.

The trace cannot price paint or GPU work: headless Chromium has no compositor
surface, so `Rasterize` stays at 0 ms. A slow `backdrop-filter` or a large blur
on a real display would not appear in these numbers.

## Canvas lyrics benchmark

`docs/perf/lyrics-bench.html` + `scripts/perf/lyricsProbe.ts` mount the real
`LyricsCanvasRenderer` with word-level lyrics and keep the song "playing" so the
live line animates every frame. Run the web dev server and open
`/docs/perf/lyrics-bench.html`; the page exposes `window.probe` and prints its result.

Measured in headless Chromium through CDP (640×720 at dpr 2, 4 s sample,
software rasterisation, so the absolute milliseconds are not a GPU figure — the
per-frame canvas calls and the relative change are):

| Per frame              | Before | After |
| ---------------------- | -----: | ----: |
| `fillText` calls       |  17.15 | 10.12 |
| `createLinearGradient` |   3.01 |  1.01 |
| `drawImage` calls      |   6.88 |  8.89 |
| `clearRect` calls      |   2.02 |  2.02 |

What changed:

- a token that has been swept completely is painted edge to edge by its
  highlight, so the muted base pass under it is skipped — one text draw less per
  sung word (`canvas/drawWord.ts`);
- the white alpha strings are interned per quantised alpha instead of formatted
  per token per frame;
- the edge fog is one cached strip stretched into place instead of a new
  `CanvasGradient` per tweening frame (`canvas/edgeFog.ts`) — that is where the
  two extra `drawImage` calls come from;
- the bitmap bookkeeping reuses one `Set`, and the lit-token cache key counts in
  a loop instead of allocating a filtered array per line per frame.

The renderer's own JS self time in a 3 s profile fell from ~23 ms to ~13 ms; the
remaining cost is canvas rasterisation of the text bitmaps, not scripting.

## High-refresh displays

Two per-frame costs grew with the panel instead of with what changes on screen:

- **The live lyric line was re-rasterised every frame.** The bitmap key in
  `canvas/sceneLines.ts` was the rAF timestamp, so a 200 Hz panel rebuilt the
  karaoke line's text bitmap 200 times a second. The key is now bucketed at
  `LIVE_BITMAP_BUCKET_MS = 8`: at most 125 rebuilds a second, about 100 on a
  200 Hz panel, and unchanged at 60 Hz where frames are already further apart.
  The canvas still presents every refresh — only the expensive text raster is
  reused between frames, and the sweep edge moves under a pixel in 8 ms.
- **The adaptive quality guard was blind above 60 Hz.** `isStrained` compared
  the median frame time with a fixed 24 ms, so a 200 Hz panel running at
  80–120 fps looked healthy next to it and never stepped the effects down —
  which is exactly the case that reads as laggy. The steady-cadence threshold
  is now `min(24 ms, 1.5 × refresh interval)` (7.5 ms at 200 Hz), using the
  panel rate from `useDisplayRefreshRate()`. The late-frame test keeps its
  60 Hz floor, so an occasional doubled refresh is still not a downgrade.

Both fixes depend on knowing the panel rate, and that measurement was the next
bottleneck: one 500 ms window taken at mount. On Chrome that window runs while
the app is still booting at 60 Hz, so a 200 Hz screen was recorded as 60 for the
rest of the session — `KawarpWrapper` then paced the effect at 60/30 fps and
`isStrained` judged frames against a 25 ms budget. `detectRefreshRate()` now
samples three 500 ms windows with a gap between them and keeps the fastest
cadence (`bestRefreshRate()`), because frames are only ever delivered late, and
`useDisplayRefreshRate()` re-measures after a fallback reading: once 2.5 s after
mount and once on the next visible frame, at most twice per session. A real
60 Hz panel simply reads 60 every time.

## React and background work

- Timeline updates arrive from the audio element's `timeupdate` (roughly 4 per
  second), not from a frame loop, so the mini player and the timeline re-render a
  few times a second during playback.
- `FrameLoop` stops scheduling when the lyrics canvas is off screen or the
  window is hidden, and only polls every 50 ms when nothing is animating.
- The ambient effect runs in a worker, stops while paused and while off screen,
  and renders at most 30 fps at half resolution; its CSS blur is dropped below
  4 px and the softening is folded into the render scale instead.
- `useAdaptiveVisuals` samples frame deltas for 3 s every 10 s and steps the
  visual mode down one level after two strained windows. It only lowers the
  session mode, never the saved preference.

## `backdrop-filter` above a moving surface

The player's chrome floats over the warp. A `backdrop-filter` on one of those
panels is not a one-off: the compositor has to copy and blur the backdrop again
on every frame the surface under it changes, and in the fullscreen player that
surface changes at the display rate. The chrome is small, so the cost is easy to
miss in a still screenshot and easy to feel while a song plays, and it is the
one cost that grows with the monitor while the work behind it stays the same.

The expensive version of this was the two **full-height** edge bands over the
lyrics, at 18%/26% of the viewport: ~17 ms per frame. At their present 56 px and
72 px, with the mask fading the blur out before the band ends, the cost is in
the noise — so they stay, because that soft edge is the effect people notice.
The 2 px notch blur and the `backdrop-blur-xl` on the like button are gone in
favour of static translucency, where nobody can tell the difference and the
panel sits over the moving background the whole time.

`playerSurfaces.test.ts` keeps the notch and the like button free of
`backdrop-filter`, and pins the lyrics bands to their small heights so they
cannot grow back into the measured-expensive range.

A machine can also be fast and still rasterise on the CPU: driver blocklists and
a switched-off "use hardware acceleration" setting both do it. `isSoftwareGpu()`
(`shared/lib/deviceTier.ts`) now starts those machines in `lite` instead of
`balanced`, because the warp, the ambient canvas and the lyrics are all their
CPU's problem in that state.

## Album colours in the player

The fullscreen player tints its progress fill, play glyph, cover shadow and the
lyrics edge from the current cover. It is the cheapest kind of effect: colour
values that change when the track does, with no new animated surface.

- Sampling reuses the wallpaper pipeline (`paletteFromPixels`) on a 40×40
  thumbnail, then re-tunes lightness for the player's fixed dark surface.
  Measured here: **0.21 ms per sample** (1,600 px, 500 runs, jsdom/Node — the
  canvas draw is not in that number because this VM has no rasteriser). It runs
  once per cover, not per frame.
- The image is the one the player already decoded for the cover
  (`loadCoverElement`), so the feature adds no request and no decode, and
  concurrent callers share a single extraction.
- Palettes are cached by cover URL in a 60-entry LRU, which covers album runs
  and the preloaded previous/next tracks.
- The paint cost is three `background-color` transitions, one `box-shadow`
  transition and two statically masked colour bands over the lyrics. None is a
  `backdrop-filter` or a rAF loop, and none grows with the monitor.
- `--album-*` tokens are written on the player root only. The wallpaper keeps
  `--accent-primary` on `<html>`, and the player's styles fall back to it when
  the setting is off.

## Dialog input latency

Dialogs were the slowest interaction in the app. On the production web build at
1440x900 (guest), opening the create-playlist dialog took **218.5 ms** from
click to the next presented frame, and typing in its title field cost **84.6 ms
p50 / 118.3 ms p95** per keystroke. Event Timing recorded no long tasks; LoAF
recorded 18 frames up to 207 ms with zero blocking time, which puts the cost in
paint/composite rather than JavaScript.

The cause was two `backdrop-filter` layers over the page: the full-screen scrim
(`backdrop-blur-[2px]`, over `bg-black/15`) and the dialog panel
(`backdrop-blur-2xl`). Every change inside the panel forced the compositor to
re-blur the whole page behind it. Isolating them: 63.3 ms per key with both,
23.9 ms with only the scrim blur removed, 50.4 ms with only the panel blur
removed, 11.8 ms with neither.

Both layers are gone from `Dialog`. The panel keeps `bg-surface-glass`, which is
90–92% opaque, so the blur was barely visible; the 2 px scrim blur was invisible
entirely. `dialogSurfaces.test.ts` keeps them from coming back.

| Interaction (1440x900, production build) |          Before |   After |
| ---------------------------------------- | --------------: | ------: |
| Dialog open, click → next frame          |        218.5 ms | 27.9 ms |
| Keystroke in dialog, p50                 |         84.6 ms | 16.8 ms |
| Keystroke in dialog, p95                 |        118.3 ms | 33.3 ms |
| Slow animation frames (LoAF)             | 18 (max 207 ms) |       0 |

Signed-out library visits also requested `GET /v1/me/library/{albums,artists,playlists}`
and collected three 401s each time, because saved collections are account data
with no local fallback. `useExternalItems` now takes `enabled` from
`useSessionSignedIn()`, so those requests only happen with a session. Over the
same three-round-trip navigation measurement the request count fell from 9 to 1.

Route changes (27.3 ms p50 click → next frame), library tab switches (27.5 ms)
and search typing (16.2 ms p50 key → next frame) were re-measured and are
unchanged: those numbers are at the 60 Hz headless vsync floor, not a render
cost. The fullscreen player and its lyrics view could not be measured in this
environment without a signed-in stream; the mount is a separate open item.

## Measured on this pass

`scripts/perf/lyricsProbe.ts` now takes the canvas size and the lyric shape from
its query string (`?w=1150&h=1400&dpr=1.5&wordMs=320&longMs=1800&instrumental=4`),
so the probe can be pointed at the box the player actually draws. At 1700×1400
at dpr 2 with glow words and instrumental lines, the renderer's scripting cost
is ~0.3 ms per frame (`FireAnimationFrame` 55 ms across a 3 s trace, two rAF
loops), so the canvas is not what a fast machine is waiting on. Headless
Chromium does not rasterise or composite the page, so paint and GPU cost still
cannot be measured here; that is exactly why the fix above targets the one
category that is known to be expensive per frame regardless of GPU speed.

## Playback startup instrumentation

Startup is provider resolution, not render. The clean guest SoundCloud runs
measured 1.17 s, 1.35 s, 1.38 s and 1.88 s click-to-playing, with 96–98% of the
wait before the audio element had a source; the click handler, metadata and
artwork were all in the low-millisecond range. That means the useful
distinctions are *which provider stage* and *which fallback branch*, and both
used to be spread across five modules with no shared clock.

`src/shared/media/playbackStartupTrace.ts` records those stages against one
origin for a foreground load. It is a no-op in a production bundle and a
speculative preload suspends it, so its stages cannot pollute the run:

```text
resolve:start → r2:lookup → r2:start/token/response (or r2:known_miss/r2:skipped)
  → youtube:profile ×N → youtube:first_refusal → soundcloud:hedge_start
  → youtube:all_refused → soundcloud:search_start/search_done
  → soundcloud:lookup/media_url → hls:start/complete
  → resolve:stream → audio:src → audio:metadata → audio:playing
```

It prints one line when a run ends. In a dev build the same data and two
probes are on `window`:

```js
__webportPlayback.print();          // recent runs, one line each
await __webportPlayback.r2Probe("dQw4w9WgXcQ"); // signed-in R2 stages
__webportPlayback.soundcloudCache();// resolution-cache occupancy
```

`r2Probe` is the measurement the signed-in path needed: it reports token time,
presign request time, status/code, and the first byte of the presigned object
(through `/__media` on web, the raw url on desktop). It bypasses the backoff
pause so an earlier failure does not hide the current state, and it never
changes the pause itself. It exists only in a dev build, so run
`pnpm dev` signed in, against a production-like API, and capture it before
treating any R2 number as a baseline.

### Refusal hedge

The other catalog now starts on the first definitive refusal
(`youtube:first_refusal`) rather than after the whole YouTube sweep: a 403 on a
stream URL, or a bot-check/sign-in playability response. A video-specific
refusal ("Video unavailable", an age prompt) is not in that class, because a
re-upload may still play it. The sweep still owns the result: a profile, a
curated stand-in, or an accepted re-upload returns YouTube and aborts the
SoundCloud search. When every client refused (`youtube:all_refused`), the
re-upload sweep is skipped as before. On a partial refusal, the two replacement
searches (curated catalog + alternate uploads) run in parallel; at least one
re-upload is always probed, and the rest stop after **3.5 s** from the first
refusal only once the other catalog has actually produced a candidate. A lookup
that found nothing never cuts the sweep short. Without a definitive refusal
nothing is started early, so a healthy YouTube path pays nothing.

The old trace could not attribute its 10.4 s selection; this run's trace names
the branch directly. Measure n≥5 refused tracks before quoting a saving.

### SoundCloud resolution cache

`resolveSoundCloudStream` now caches the track lookup (metadata plus transcoding
list, 5 min) and the signed media URL (never longer than the URL's own expiry,
with 30 s of headroom, capped at 4 min). The first play is unchanged; a repeat
resolution removes both relayed API calls (measured at 903 ms + 472 ms in one
probe, 0 ms from cache). A failure while using cached metadata invalidates both
that track and its signed urls, then re-resolves once before the track is
called unplayable. The HLS
download is **not** cached — the audio cache remains the layer for played bytes.

### Known R2 misses

An uncached video used to pay the Liner presign on every play, even after a
`PLAYBACK_NOT_FOUND`. `resolveLinerStream` now remembers that answer for 10
minutes (bounded map) and records `r2:known_miss` instead of `r2:start`; a
successful presign clears it, other failures are not remembered, and a
signed-out session skips it. The first uncached play is unchanged. This is what
the reported ~0.8 s desktop start is made of: the presign is on the critical
path before YouTube. Use `__webportPlayback.print()` signed in to see whether
`r2:response=404` or `youtube:*` owns the wait.

Still unmeasured here: a signed-in presign and R2 object fetch, real YouTube
success on a non-refused address, and compositor FPS. `r2Probe` exists so the
first of those can be answered from the listener's own signed-in app instead of
being estimated.

## Still unmeasured here

- **Transparent Electron window.** `electron/main.ts` creates the main window
  with `transparent: true`. On Windows that takes the window off the normal
  compositing path (layered window, DWM blends the page every frame), which is a
  common cause of a whole-app frame ceiling on fast hardware. This predates the
  recent player work, but it cannot be measured from a browser or a headless VM.
  Setting `transparent: false` with an opaque `backgroundColor` is the experiment
  that settles it; it changes how the rounded window corners look on Windows.
- **GPU cost of the stacked surfaces.** The warp target, the ambient canvas and
  the lyrics canvas are all live at once in the fullscreen player. Only the
  software-raster numbers above were measurable in this environment.
