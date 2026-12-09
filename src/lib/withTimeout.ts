/** Bound an unabortable browser/library request. A late resource must be disposed
 * after timeout, otherwise a closed workout can unexpectedly light the camera. */
export function withTimeout<T>(pending: Promise<T>, timeoutMs: number, message: string, onLate?: (value: T) => void): Promise<T> {
  return new Promise((resolve, reject) => {
    const deadline = performance.now() + timeoutMs;
    let expired = false;
    const expire = () => {
      if (expired) return;
      expired = true;
      clearTimeout(timer);
      reject(new DOMException(message, 'TimeoutError'));
    };
    const timer = setTimeout(expire, timeoutMs);
    // Timer tasks can be delayed by renderer load. A promise observed at or
    // after the monotonic deadline cannot authorize use of a late result.
    pending.then((value) => {
      if (!expired && performance.now() >= deadline) expire();
      if (expired) {
        try { onLate?.(value); } catch { /* cleanup must not create an unhandled rejection */ }
      } else {
        clearTimeout(timer);
        resolve(value);
      }
    }, (error: unknown) => {
      if (expired) return;
      if (performance.now() >= deadline) { expire(); return; }
      clearTimeout(timer);
      reject(error);
    });
  });
}
