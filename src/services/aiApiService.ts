import type { AiCompletionPayload } from './aiTypes';
import { requestLocalAiCompletion } from './localAiCompletionService';
import { getLocalAiStatus, startLocalAiWarmup } from './localGemmaService';
export type { AiCompletionPayload, AiMessage } from './aiTypes';

/** Use the server API during first download; subsequent ready calls stay local.
 * A failure never cancels the shared background model download. */
export async function requestAiCompletion(payload: AiCompletionPayload, signal?: AbortSignal): Promise<Response> {
  signal?.throwIfAborted();
  startLocalAiWarmup();
  if (getLocalAiStatus().state === 'ready') {
    try { return await requestLocalAiCompletion(payload, signal); }
    catch (error) { if (signal?.aborted) throw error; }
  }
  const isExtension = globalThis.location?.protocol === 'chrome-extension:';
  const endpoint = isExtension ? 'https://www.startlytab.com/api/ai' : '/api/ai';
  return fetch(endpoint, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload), signal,
  });
}
