// Runtime model integrity: no unverified model bytes reach the SDK.
export const POSE_MODEL_PIN = Object.freeze({
  url: 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task',
  bytes: 5777746,
  sha256: '59929e1d1ee95287735ddd833b19cf4ac46d29bc7afddbbf6753c459690d574a',
});
type Pin = Readonly<{ url: string; bytes: number; sha256: string }>;
type FetchModel = (url: string, init: RequestInit) => Promise<Response>;
const invalid = () => new DOMException('Pose model integrity check failed', 'DataError');
const unavailable = () => new DOMException('Pose model response unavailable', 'NetworkError');
function active(signal: AbortSignal) {
  if (signal.aborted) throw new DOMException('Pose model download cancelled', 'AbortError');
}
function discard(response: Response) {
  void response.body?.cancel().catch(() => undefined);
}
async function loadVerified(pin: Pin, signal: AbortSignal, fetchModel: FetchModel): Promise<Uint8Array<ArrayBuffer>> {
  active(signal);
  let response: Response;
  try {
    response = await fetchModel(pin.url, {
      method: 'GET', mode: 'cors', credentials: 'omit', redirect: 'error',
      cache: 'no-store', signal,
    });
  } catch {
    active(signal);
    throw unavailable();
  }
  // An owned offline worker can synthesize a Response with an empty URL.
  // Empty URL is not freshness evidence; all responses must pass exact bytes.
  if (signal.aborted) { discard(response); active(signal); }
  if (response.status !== 200 || response.redirected || !response.body ||
      ['opaque', 'opaqueredirect', 'error'].includes(response.type) ||
      (response.url !== '' && response.url !== pin.url)) {
    discard(response);
    throw unavailable();
  }
  const bytes = new Uint8Array(pin.bytes);
  const reader = response.body.getReader();
  const abort = () => { void reader.cancel().catch(() => undefined); };
  let offset = 0, finished = false;
  signal.addEventListener('abort', abort, { once: true });
  try {
    active(signal);
    while (true) {
      const part = await reader.read();
      active(signal);
      if (part.done) { finished = true; break; }
      if (!(part.value instanceof Uint8Array) || part.value.byteLength > pin.bytes - offset) throw invalid();
      bytes.set(part.value, offset);
      offset += part.value.byteLength;
    }
  } catch (error) {
    active(signal);
    if (error instanceof DOMException && error.name === 'DataError') throw error;
    throw unavailable();
  } finally {
    signal.removeEventListener('abort', abort);
    if (!finished) abort();
    reader.releaseLock();
  }
  if (offset !== pin.bytes) throw invalid();
  let hash: ArrayBuffer;
  try {
    hash = await crypto.subtle.digest('SHA-256', bytes);
  } catch {
    active(signal);
    throw invalid();
  }
  active(signal);
  const hex = Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('');
  if (hex !== pin.sha256) throw invalid();
  return bytes;
}

/** One source per capture request; each SDK attempt gets a separate reader.
 * Demand-driven: the SDK may initialize its runtime before reading the model.
 * Nothing is enqueued until the full model passes size and SHA-256. A GPU
 * failure can reuse verified bytes on CPU, but never bypass verification. */
export function createVerifiedModelSource(pin: Pin, signal: AbortSignal, fetchModel: FetchModel = fetch) {
  const stable = Object.freeze({ url: pin.url, bytes: pin.bytes, sha256: pin.sha256 });
  if (!Number.isSafeInteger(stable.bytes) || stable.bytes <= 0 || stable.bytes > 16 * 1024 * 1024 ||
      !/^[a-f0-9]{64}$/.test(stable.sha256)) throw invalid();
  let pending: Promise<Uint8Array<ArrayBuffer>> | undefined;
  return Object.freeze({
    reader(): ReadableStreamDefaultReader<Uint8Array> {
      let cancelled = false;
      return new ReadableStream<Uint8Array>({
        async pull(controller) {
          try {
            active(signal);
            const bytes = await (pending ??= loadVerified(stable, signal, fetchModel));
            if (cancelled) return;
            active(signal);
            // The SDK may consume or mutate its own copy; retain exact bytes.
            controller.enqueue(bytes.slice());
            controller.close();
          } catch (error) {
            if (!cancelled) controller.error(error);
          }
        },
        cancel() { cancelled = true; },
      }, { highWaterMark: 0 }).getReader();
    },
  });
}
export function createPinnedPoseModel(url: string, signal: AbortSignal) {
  if (url !== POSE_MODEL_PIN.url) throw invalid();
  return createVerifiedModelSource(POSE_MODEL_PIN, signal);
}
