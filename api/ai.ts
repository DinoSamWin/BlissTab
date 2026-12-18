import type { IncomingMessage, ServerResponse } from 'node:http';
import { once } from 'node:events';
import { handleAiRequest } from '../server/aiProxy.js';

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  const chunks: Buffer[] = [];
  let size = 0;
  const parsedBody = (req as IncomingMessage & { body?: unknown }).body;
  if (parsedBody !== undefined) {
    const bytes = Buffer.from(typeof parsedBody === 'string' ? parsedBody : JSON.stringify(parsedBody));
    if (bytes.length > 96_000) { res.writeHead(413).end(); return; }
    chunks.push(bytes);
  }
  if (parsedBody === undefined) for await (const chunk of req) {
    const bytes = Buffer.from(chunk); size += bytes.length;
    if (size > 96_000) { res.writeHead(413).end(); return; }
    chunks.push(bytes);
  }
  const headers = new Headers();
  for (const [key, value] of Object.entries(req.headers)) {
    if (value !== undefined) headers.set(key, Array.isArray(value) ? value.join(', ') : value);
  }
  const controller = new AbortController();
  res.on('close', () => { if (!res.writableEnded) controller.abort(); });
  const response = await handleAiRequest(new Request('https://www.startlytab.com/api/ai', {
    method: req.method, headers, signal: controller.signal,
    ...(['POST', 'PUT', 'PATCH'].includes(req.method || '') ? { body: Buffer.concat(chunks).toString('utf8') } : {}),
  }));
  res.writeHead(response.status, Object.fromEntries(response.headers));
  if (!response.body) { res.end(); return; }
  const reader = response.body.getReader();
  try {
    while (!controller.signal.aborted) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!res.write(value)) await once(res, 'drain', { signal: controller.signal });
    }
    res.end();
  } catch { if (!res.writableEnded) res.destroy(); }
  finally { await reader.cancel().catch(() => {}); }
}
