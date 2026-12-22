// Generic poller. The platform confirms state from on-chain EVENTS, not from the
// broadcast result — only checkout has a /confirm endpoint; orders/disputes are
// projected by the indexer. So flows reconcile by polling a predicate over a fresh
// read, never by trusting the tx receipt alone.
export interface WaitForOptions {
  /** Max total wait in ms (default 120s). Nonpositive values skip the first read and reject. */
  timeoutMs?: number;
  /** Delay between polls in ms (default 2s). */
  intervalMs?: number;
  /** Stops polling immediately. A read already in progress may still finish. */
  signal?: AbortSignal;
}

export async function waitFor<T>(
  read: () => Promise<T>,
  done: (value: T) => boolean,
  opts: WaitForOptions = {},
): Promise<T> {
  const timeoutMs = opts.timeoutMs ?? 120_000;
  const intervalMs = opts.intervalMs ?? 2_000;
  const deadline = Date.now() + timeoutMs;
  const { signal } = opts;
  const timeout = () => new Error(`waitFor: predicate not satisfied within ${timeoutMs}ms`);
  if (signal?.aborted) throw new Error("waitFor: aborted");
  if (timeoutMs <= 0) throw timeout();

  // Bound the caller's wait even if a read never settles. Only the reader can
  // cancel its own I/O, so ignore late results and never schedule a new poll.
  return new Promise<T>((resolve, reject) => {
    let stopped = false;
    let nextPoll: ReturnType<typeof setTimeout> | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const abort = () => fail(new Error("waitFor: aborted"));
    function stop() {
      stopped = true;
      clearTimeout(timer);
      clearTimeout(nextPoll);
      signal?.removeEventListener("abort", abort);
    }
    function fail(error: unknown) {
      stop();
      reject(error);
    }
    function expired() {
      if (!stopped && Date.now() >= deadline) fail(timeout());
      return stopped;
    }
    async function poll() {
      if (expired()) return;
      try {
        const value = await read();
        if (expired()) return;
        const ready = done(value);
        if (expired()) return;
        if (ready) {
          stop();
          resolve(value);
        } else {
          nextPoll = setTimeout(poll, intervalMs);
        }
      } catch (error) {
        if (!stopped) fail(error);
      }
    }
    signal?.addEventListener("abort", abort, { once: true });
    if (Number.isFinite(deadline)) {
      // Node clamps oversized timer delays to 1ms.
      const arm = () => {
        if (!expired()) timer = setTimeout(arm, Math.min(2147483647, deadline - Date.now()));
      };
      arm();
    }
    void poll();
  });
}
