/**
 * Abort signals that work in every browser the app supports.
 *
 * `AbortSignal.timeout` is Safari 16+ / Chrome 103+ and `AbortSignal.any` is
 * Safari 17.4+ / Chrome 116+. Both are missing on older iOS Safari builds and
 * on Chromebooks pinned to an older Chrome, and calling them unguarded threw a
 * TypeError before the request reached the network. That is why the home feed
 * answered "Couldn't load your home feed" on those devices even though
 * playback, which never built one of these signals, kept working.
 *
 * The fallbacks only use `AbortController`, which every supported browser has.
 */

type AbortSignalStatics = {
  timeout?: (milliseconds: number) => AbortSignal;
  any?: (signals: AbortSignal[]) => AbortSignal;
};

function nativeStatics(): AbortSignalStatics {
  return typeof AbortSignal === "undefined"
    ? {}
    : (AbortSignal as unknown as AbortSignalStatics);
}

/** An `AbortSignal.timeout` replacement: aborts once the deadline passes. */
export function timeoutSignal(timeoutMs: number): AbortSignal {
  const timeout = nativeStatics().timeout;
  if (typeof timeout === "function") {
    return timeout.call(AbortSignal, timeoutMs);
  }

  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort(new DOMException("The request timed out.", "TimeoutError"));
  }, timeoutMs);
  // Node timers keep the process alive; browser timers have no unref.
  (timer as unknown as { unref?: () => void }).unref?.();
  return controller.signal;
}

/** An `AbortSignal.any` replacement: aborts as soon as one input aborts. */
export function anySignal(signals: readonly AbortSignal[]): AbortSignal {
  const any = nativeStatics().any;
  if (typeof any === "function") {
    return any.call(AbortSignal, [...signals]);
  }

  const controller = new AbortController();
  for (const signal of signals) {
    if (signal.aborted) {
      controller.abort(signal.reason);
      break;
    }
    signal.addEventListener("abort", () => controller.abort(signal.reason), {
      once: true,
    });
  }
  return controller.signal;
}
