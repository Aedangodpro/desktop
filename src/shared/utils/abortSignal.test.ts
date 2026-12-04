import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { anySignal, timeoutSignal } from "./abortSignal";

// The fallbacks exist for browsers where these statics are absent, so the tests
// remove them the same way those browsers do.
const statics = AbortSignal as unknown as {
  timeout?: unknown;
  any?: unknown;
};
let savedTimeout: unknown;
let savedAny: unknown;

beforeEach(() => {
  savedTimeout = statics.timeout;
  savedAny = statics.any;
  statics.timeout = undefined;
  statics.any = undefined;
  vi.useFakeTimers();
});

afterEach(() => {
  statics.timeout = savedTimeout;
  statics.any = savedAny;
  vi.useRealTimers();
});

describe("timeoutSignal", () => {
  it("aborts after the deadline when AbortSignal.timeout is missing", () => {
    const signal = timeoutSignal(1_000);
    expect(signal.aborted).toBe(false);

    vi.advanceTimersByTime(999);
    expect(signal.aborted).toBe(false);

    vi.advanceTimersByTime(1);
    expect(signal.aborted).toBe(true);
    expect((signal.reason as DOMException).name).toBe("TimeoutError");
  });

  it("uses the native helper when the browser has it", () => {
    const native = new AbortController().signal;
    const spy = vi.fn(() => native);
    statics.timeout = spy;

    expect(timeoutSignal(500)).toBe(native);
    expect(spy).toHaveBeenCalledWith(500);
  });
});

describe("anySignal", () => {
  it("aborts when one input aborts, forwarding its reason", () => {
    const first = new AbortController();
    const second = new AbortController();
    const combined = anySignal([first.signal, second.signal]);

    expect(combined.aborted).toBe(false);
    first.abort(new Error("caller cancelled"));
    expect(combined.aborted).toBe(true);
    expect((combined.reason as Error).message).toBe("caller cancelled");
  });

  it("starts aborted when an input already is", () => {
    const aborted = new AbortController();
    aborted.abort(new Error("early"));

    const combined = anySignal([aborted.signal, new AbortController().signal]);
    expect(combined.aborted).toBe(true);
    expect((combined.reason as Error).message).toBe("early");
  });

  it("uses the native helper when the browser has it", () => {
    const native = new AbortController().signal;
    const spy = vi.fn(() => native);
    statics.any = spy;
    const signals = [new AbortController().signal];

    expect(anySignal(signals)).toBe(native);
    expect(spy).toHaveBeenCalledWith(signals);
  });
});
