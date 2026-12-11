/** Bound an unabortable browser/library request. A late resource must be disposed
 * after timeout, otherwise a closed workout can unexpectedly light the camera. */
export function withTimeout<T>(pending: Promise<T>, timeoutMs: number, message: string, onLate?: (value: T) => void): Promise<T> {
  return new Promise((resolve, reject) => {
    let expired = false;
    const deadlineAt = performance.now() + timeoutMs;
    const expire = () => {
      if (expired) return;
      expired = true;
      reject(new DOMException(message, 'TimeoutError'));
    };
    const timer = setTimeout(expire, timeoutMs);
    pending.then((value) => {
      // A busy renderer may deliver settlement before an overdue timer task.
      clearTimeout(timer);
      if (performance.now() >= deadlineAt) expire();
      if (expired) {
        try { onLate?.(value); } catch { /* cleanup must not create an unhandled rejection */ }
      } else {
        resolve(value);
      }
    }, (error: unknown) => {
      clearTimeout(timer);
      if (performance.now() >= deadlineAt) expire();
      if (!expired) reject(error);
    });
  });
}
