import { test } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
const bundle = await build({ entryPoints: ['src/services/returnSnippetBuffer.ts'], bundle: true, write: false, format: 'esm', platform: 'node' });
const { ReturnSnippetBuffer } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`);

test('short return consumes prepared work once, including an in-flight result', async () => {
  let finish;
  let calls = 0;
  const buffer = new ReturnSnippetBuffer();
  buffer.prepare('same-state', () => { calls++; return new Promise(resolve => { finish = resolve; }); });
  buffer.prepare('same-state', () => { calls++; return Promise.resolve('wrong'); });
  await Promise.resolve();
  const pending = buffer.take('same-state');
  finish('ready');
  assert.equal(await pending, 'ready');
  assert.equal(calls, 1);
  assert.equal(buffer.take('same-state'), undefined);
});

test('long return expires from start time, even when generation just completed', async () => {
  let time = 0;
  let finish;
  const buffer = new ReturnSnippetBuffer(120_000, () => time);
  buffer.prepare('same-state', () => new Promise(resolve => { finish = resolve; }));
  await Promise.resolve();
  time = 120_001;
  finish('stale');
  assert.equal(buffer.take('same-state'), undefined);
});

test('changed state and preference reset discard speculative work', async () => {
  const buffer = new ReturnSnippetBuffer();
  buffer.prepare('morning', () => Promise.resolve('morning-line'));
  assert.equal(buffer.take('afternoon'), undefined);
  buffer.prepare('state', () => Promise.resolve('line'));
  buffer.clear();
  assert.equal(buffer.take('state'), undefined);
});

test('failed background generation cannot produce an unhandled rejection', async () => {
  const buffer = new ReturnSnippetBuffer();
  buffer.prepare('state', async () => { throw new Error('GPU unavailable'); });
  assert.equal(await buffer.take('state'), undefined);
});
