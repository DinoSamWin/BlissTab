import type { WebWorkerMLCEngine } from '@mlc-ai/web-llm';
import { GEMMA_MODEL_ID, GEMMA_WEIGHTS_URL, GEMMA_PROGRAM_PATH } from './localGemmaConfig';

export type LocalAiStatus = {
  state: 'idle' | 'loading' | 'ready' | 'unavailable' | 'error';
  progress: number;
  error?: string;
};
let status: LocalAiStatus = { state: 'idle', progress: 0 };
let enginePromise: Promise<WebWorkerMLCEngine> | undefined;
let worker: Worker | undefined;
let retryAfter = 0;
let idleTimer: ReturnType<typeof setTimeout> | undefined;
let activeRequests = 0;
let queue: Promise<void> = Promise.resolve();

export function getLocalAiStatus(): Readonly<LocalAiStatus> {
  return { ...status };
}

export function waitWithSignal<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return promise;
  if (signal.aborted) return Promise.reject(signal.reason || new DOMException('Aborted', 'AbortError'));
  return new Promise((resolve, reject) => {
    const aborted = () => { cleanup(); reject(signal.reason || new DOMException('Aborted', 'AbortError')); };
    const cleanup = () => signal.removeEventListener('abort', aborted);
    signal.addEventListener('abort', aborted, { once: true });
    promise.then(value => { cleanup(); resolve(value); }, error => { cleanup(); reject(error); });
  });
}

function scheduleUnload() {
  clearTimeout(idleTimer);
  if (activeRequests) return;
  // A new-tab page must not keep its GPU model resident indefinitely.
  idleTimer = setTimeout(() => {
    if (activeRequests) return;
    worker?.terminate();
    worker = undefined;
    enginePromise = undefined;
    status = { state: 'idle', progress: 0 };
  }, typeof document !== 'undefined' && document.hidden ? 1_500 : 90_000);
}

export function warmLocalGemma(): Promise<WebWorkerMLCEngine> {
  if (enginePromise) return enginePromise;
  if (Date.now() < retryAfter) return Promise.reject(new Error(status.error || 'Local Gemma is unavailable.'));
  const gpu = (globalThis.navigator as Navigator & { gpu?: { requestAdapter(): Promise<unknown> } } | undefined)?.gpu;
  if (!globalThis.isSecureContext || !gpu || typeof Worker === 'undefined') {
    status = { state: 'unavailable', progress: 0, error: 'This browser does not support local WebGPU inference.' };
    retryAfter = Date.now() + 60_000;
    return Promise.reject(new Error(status.error));
  }
  status = { state: 'loading', progress: 0 };
  console.info('[Local AI] Loading Gemma in a background worker.');
  enginePromise = (async () => {
    if (!await gpu.requestAdapter()) throw new Error('No compatible GPU adapter is available.');
    const { CreateWebWorkerMLCEngine } = await import('@mlc-ai/web-llm');
    worker = new Worker(new URL('../workers/gemma.worker.ts', import.meta.url), { type: 'module' });
    const programUrl = new URL(`${import.meta.env.BASE_URL}${GEMMA_PROGRAM_PATH}`, window.location.href).href;
    const modelWorker = worker;
    let loadTimeout: ReturnType<typeof setTimeout> | undefined;
    let onWorkerError: ((event: ErrorEvent) => void) | undefined;
    const workerFailure = new Promise<never>((_, reject) => {
      loadTimeout = setTimeout(() => reject(new Error('Gemma model loading timed out.')), 15 * 60_000);
      onWorkerError = event => reject(new Error(event.message || 'Gemma worker failed to load.'));
      modelWorker.addEventListener('error', onWorkerError);
    });
    const engine = await Promise.race([CreateWebWorkerMLCEngine(modelWorker, GEMMA_MODEL_ID, {
      appConfig: {
        cacheBackend: 'cache',
        model_list: [{
          model_id: GEMMA_MODEL_ID,
          model: GEMMA_WEIGHTS_URL,
          model_lib: programUrl,
          overrides: { context_window_size: 4096, sliding_window_size: -1 },
        }],
      },
      initProgressCallback: report => {
        status = { state: 'loading', progress: report.progress };
      },
      logLevel: 'WARN',
    }), workerFailure]).finally(() => {
      clearTimeout(loadTimeout);
      if (onWorkerError) modelWorker.removeEventListener('error', onWorkerError);
    });
    status = { state: 'ready', progress: 1 };
    console.info('[Local AI] Gemma ready. Inference stays on this device.');
    scheduleUnload();
    return engine;
  })().catch(error => {
    worker?.terminate();
    worker = undefined;
    enginePromise = undefined;
    retryAfter = Date.now() + 60_000;
    status = { state: 'error', progress: 0, error: error instanceof Error ? error.message : String(error) };
    throw error;
  });
  return enginePromise;
}

export function startLocalAiWarmup(): void {
  // No modal, download button, persistent-storage permission, or cloud request.
  void warmLocalGemma().catch(error => console.info('[Local AI] Using existing local copy while Gemma is unavailable:', error.message));
}

export async function acquireLocalGemma(signal?: AbortSignal): Promise<{
  engine: WebWorkerMLCEngine;
  release: () => void;
}> {
  // Request cancellation must not cancel the shared background model download.
  signal?.throwIfAborted();
  const engine = await waitWithSignal(warmLocalGemma(), signal);
  clearTimeout(idleTimer);
  activeRequests += 1;
  const previous = queue;
  let releaseQueue!: () => void;
  queue = new Promise(resolve => { releaseQueue = resolve; });
  let released = false;
  const release = () => {
    if (released) return;
    released = true;
    activeRequests -= 1;
    releaseQueue();
    scheduleUnload();
  };
  try {
    await waitWithSignal(previous, signal);
    return { engine, release };
  } catch (error) {
    // Keep queue ordering when an aborted request was waiting behind another one.
    void previous.then(release);
    throw error;
  }
}

// Release idle models in background tabs so opening several new tabs does not
// keep a GPU allocation in every page. Downloaded weights stay in browser cache.
if (typeof document !== 'undefined') {
  const onVisibilityChange = () => {
    if (status.state === 'ready') scheduleUnload();
  };
  document.addEventListener('visibilitychange', onVisibilityChange);
  import.meta.hot?.dispose(() => document.removeEventListener('visibilitychange', onVisibilityChange));
}
