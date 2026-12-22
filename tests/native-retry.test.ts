import { describe, expect, it, vi } from "vitest";
import { CallNativeWithRetry, IsRateLimitedRefusal } from "@/lib/dupexam/executor";

/** The native-bridge retry contract suite — the rate-limited refusal is the ONE transient class the renderer waits out. The limiter in the main process used to cap bulk moves at 64 mutations/second with no renderer pacing, so a 986-file organize run settled as "64 moved, 922 failed" in a single second; the retry contract (one paced retry per refusal) plus the raised budget means an over-budget second can no longer fail files permanently. */

describe("the rate-limit refusal probe", () => {
  it("recognizes the limiter's refusal text and nothing else", () => {
    // The exact bridge reason string.
    expect(IsRateLimitedRefusal("rate limited — too many native file operations per second; slow down or batch smaller")).toBe(true);
    // Case-insensitive.
    expect(IsRateLimitedRefusal("RATE LIMITED")).toBe(true);
    // Every other refusal class settles as a failure, never a retry.
    expect(IsRateLimitedRefusal("the move was refused (EPERM)")).toBe(false);
    expect(IsRateLimitedRefusal("")).toBe(false);
    expect(IsRateLimitedRefusal(null)).toBe(false);
    expect(IsRateLimitedRefusal(undefined)).toBe(false);
  });
});

describe("the single rate-limit retry", () => {
  it("retries once when the first refusal is rate limited, then returns the second answer", async () => {
    // Two calls: the first refused by the limiter, the second succeeds.
    const call = vi.fn()
      .mockResolvedValueOnce({ Ok: false, Reason: "rate limited — too many native file operations per second; slow down or batch smaller" })
      .mockResolvedValueOnce({ Ok: true, Reason: "" });
    const outcome = await CallNativeWithRetry(call);
    expect(outcome.Ok).toBe(true);
    expect(call).toHaveBeenCalledTimes(2);
  });

  it("never retries a non-rate-limited refusal", async () => {
    // A permission refusal settles immediately.
    const call = vi.fn().mockResolvedValue({ Ok: false, Reason: "the move was refused (EBUSY)" });
    const outcome = await CallNativeWithRetry(call);
    expect(outcome.Ok).toBe(false);
    expect(call).toHaveBeenCalledTimes(1);
  });

  it("gives up after the single retry (a permanent backoff loop never lives in a bulk disposition)", async () => {
    // Both calls rate-limited: the second refusal settles as the answer.
    const call = vi.fn().mockResolvedValue({ Ok: false, Reason: "rate limited — too many native file operations per second; slow down or batch smaller" });
    const outcome = await CallNativeWithRetry(call);
    expect(outcome.Ok).toBe(false);
    expect(call).toHaveBeenCalledTimes(2);
  });
});
