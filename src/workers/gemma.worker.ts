import { WebWorkerMLCEngineHandler } from '@mlc-ai/web-llm';

// Both the worker and the compiled model program are bundled locally.
const handler = new WebWorkerMLCEngineHandler();
self.onmessage = (event: MessageEvent) => handler.onmessage(event);
