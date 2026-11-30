import { log } from "@/shared/utils/logger";

/**
 * Dev-only stage recorder for playback startup.
 *
 * The player already logs each step, but the lines are spread across five
 * modules and carry no shared clock, so "why did this start take 11 s" needed a
 * manual join across a console. This records the same steps against one origin,
 * keeps the last few runs, and prints one line when a run finishes.
 *
 * It is deliberately a no-op outside development: `enabled()` is false in a
 * production bundle, so `markStartupStage` is a single boolean check and no run
 * is retained.
 *
 * The run is opened by `resolvePlaybackStream` (foreground loads only) and
 * closed by the runtime when the element reports `playing` or fails. Provider
 * modules call `markStartupStage` without knowing which run is active; a
 * speculative preload suspends recording so its stages cannot pollute the
 * foreground run.
 */

export interface StartupStage {
  name: string;
  /** milliseconds since the run opened */
  atMs: number;
  detail?: string;
}

export interface StartupRun {
  id: number;
  trackId: string;
  /** epoch ms, for correlating with the console log */
  startedAt: number;
  stages: StartupStage[];
  outcome?: string;
  totalMs?: number;
}

const MAX_RUNS = 16;

const runs: StartupRun[] = [];
let nextRunId = 1;
let active: { run: StartupRun; origin: number } | null = null;
let suspended = 0;

function enabled(): boolean {
  return import.meta.env.DEV;
}

function finishActive(outcome: string): void {
  if (!active) return;
  const run = active.run;
  const lastStageAt = run.stages.at(-1)?.atMs ?? 0;
  run.outcome = outcome;
  // A run that never reported an end is closed at its last recorded stage,
  // not at the moment the next track happens to start: the gap is idle time,
  // not startup time.
  run.totalMs = Math.round(performance.now() - active.origin);
  active = null;
  if (outcome === "superseded") {
    run.totalMs = lastStageAt;
    return;
  }
  log(
    "cyan",
    "playback",
    `startup ${run.trackId} ${outcome} in ${run.totalMs}ms: ${formatStartupRun(run)}`,
  );
}

/** Open a run for a foreground load. A run that never finished is closed as superseded. */
export function beginStartupRun(trackId: string): void {
  if (!enabled()) return;
  if (active) finishActive("superseded");
  // A foreground load is authoritative: a preload that was resolving when it
  // started must not keep the new run's stages suspended.
  suspended = 0;
  const run: StartupRun = {
    id: nextRunId++,
    trackId,
    startedAt: Date.now(),
    stages: [],
  };
  runs.unshift(run);
  if (runs.length > MAX_RUNS) runs.length = MAX_RUNS;
  active = { run, origin: performance.now() };
  markStartupStage("resolve:start");
}

/** Record a stage on the open run. Cheap no-op when disabled or suspended. */
export function markStartupStage(name: string, detail?: string): void {
  if (!enabled() || !active || suspended > 0) return;
  active.run.stages.push({
    name,
    atMs: Math.round(performance.now() - active.origin),
    ...(detail ? { detail } : {}),
  });
}

/**
 * Close the open run, e.g. when the element starts playing or fails. This is
 * not muted by suspension: only the foreground owns the open run, so a cancel
 * or a play while a preload resolves must still close it.
 */
export function finishStartupRun(outcome: string): void {
  if (!enabled()) return;
  finishActive(outcome);
}

/**
 * Ignore stages until `resumeStartupTrace`. Used for speculative preloads: they
 * resolve through the same provider modules while the foreground run is open.
 */
export function suspendStartupTrace(): void {
  if (!enabled()) return;
  suspended += 1;
}

export function resumeStartupTrace(): void {
  if (!enabled()) return;
  suspended = Math.max(0, suspended - 1);
}

export function playbackTraces(): readonly StartupRun[] {
  return runs;
}

export function clearPlaybackTraces(): void {
  runs.length = 0;
}

function formatStage(stage: StartupStage): string {
  const detail = stage.detail ? `=${stage.detail}` : "";
  return `${stage.name}${detail}@${stage.atMs}ms`;
}

export function formatStartupRun(run: StartupRun): string {
  return run.stages.map(formatStage).join(" ");
}
