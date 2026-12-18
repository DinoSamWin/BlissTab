import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import { Readable, Writable } from 'node:stream';
import assert from 'node:assert/strict';
const require = createRequire(import.meta.url);
const directory = await mkdtemp(path.join(tmpdir(), 'startly-api-runtime-'));
try {
  const compiler = spawnSync(process.execPath, [require.resolve('typescript/bin/tsc'), '--module', 'NodeNext', '--moduleResolution', 'NodeNext', '--target', 'ES2022', '--types', 'node', '--skipLibCheck', '--outDir', directory, 'api/ai.ts', 'server/aiProxy.ts', 'src/services/perspectiveEngine/promptVersion.ts'], { encoding: 'utf8' });
  if (compiler.status !== 0) throw new Error(compiler.stdout + compiler.stderr);
  await writeFile(path.join(directory, 'package.json'), '{"type":"module"}');
  const { default: handler } = await import(pathToFileURL(path.join(directory, 'api/ai.js')).href);
  const request = Readable.from([JSON.stringify({})]);
  request.method = 'POST'; request.headers = { origin: 'https://untrusted.example', 'content-type': 'application/json' };
  const chunks = [];
  const response = new Writable({ write(chunk, _, callback) { chunks.push(chunk); callback(); } });
  response.writeHead = function(status, headers) { this.statusCode = status; this.headers = headers; return this; };
  await handler(request, response);
  assert.equal(response.statusCode, 403);
  assert.equal(JSON.parse(Buffer.concat(chunks).toString()).error, 'Origin not allowed.');
  console.log('Production ESM API loads and handles a native Node request.');
} finally { await rm(directory, { recursive: true, force: true }); }
