import { test } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';

let current;
const mockPlugin = {
  name: 'mock-local-engine',
  setup(builder) {
    builder.onResolve({ filter: /localGemmaService$/ }, () => ({ path: 'engine', namespace: 'test' }));
    builder.onLoad({ filter: /.*/, namespace: 'test' }, () => ({ contents: `
      export async function acquireLocalGemma(signal) {
        signal?.throwIfAborted();
        return globalThis.__startlyLocalAiTest.acquire();
      }
    ` }));
  },
};
const { outputFiles } = await build({ entryPoints: ['src/services/localAiCompletionService.ts'], bundle: true, write: false, format: 'esm', platform: 'node', plugins: [mockPlugin] });
const { requestLocalAiCompletion: requestAiCompletion } = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].text).toString('base64')}`);
function setup(create) {
  current = { releases: 0, interrupts: 0, requests: [] };
  globalThis.__startlyLocalAiTest = { acquire: () => ({
    engine: {
      interruptGenerate() { current.interrupts++; },
      chat: { completions: { create: async request => { current.requests.push(request); return create(request); } } },
    }, release: () => { current.releases++; },
  }) };
}

test('JSON generation preserves system-only instructions as a Gemma user turn', async () => {
  setup(() => ({ choices: [{ message: { content: '{"title":"你好"}' } }] }));
  const response = await requestAiCompletion({ messages: [{ role: 'system', content: 'Write a caring JSON report.' }], response_format: { type: 'json_object' }, max_tokens: 640 });
  assert.equal(response.headers.get('X-Startly-AI-Provider'), 'local-gemma');
  assert.equal((await response.json()).choices[0].message.content, '{"title":"你好"}');
  assert.deepEqual(current.requests[0].messages, [{ role: 'user', content: 'Write a caring JSON report.' }]);
  assert.deepEqual(current.requests[0].response_format, { type: 'json_object', schema: '{}' });
  assert.equal(current.releases, 1);
});

test('perspective/chat streaming keeps the existing SSE contract', async () => {
  setup(async function* () { yield { choices: [{ delta: { content: '你好' } }] }; yield { choices: [{ delta: { content: '，慢一点。' } }] }; });
  const response = await requestAiCompletion({ messages: [{ role: 'system', content: 'Instructions' }, { role: 'user', content: 'Prompt' }], stream: true });
  const body = await response.text();
  assert.match(body, /data: .*你好/);
  assert.match(body, /data: \[DONE\]\n\n$/);
  assert.equal(current.requests[0].messages[0].content, 'Instructions\n\nPrompt');
  assert.equal(current.releases, 1);
});

test('generation failures release the engine for the next request', async () => {
  setup(() => { throw new Error('GPU lost'); });
  await assert.rejects(requestAiCompletion({ messages: [{ role: 'user', content: 'Hello' }] }), /GPU lost/);
  assert.equal(current.releases, 1);
});

test('already aborted requests never acquire the engine', async () => {
  setup(() => assert.fail('must not generate'));
  const controller = new AbortController(); controller.abort();
  await assert.rejects(requestAiCompletion({ messages: [{ role: 'user', content: 'Hello' }] }, controller.signal), { name: 'AbortError' });
  assert.equal(current.requests.length, 0);
});

test('aborting an active stream interrupts generation and releases its slot', async () => {
  const controller = new AbortController();
  setup(async function* () { yield { choices: [{ delta: { content: 'first' } }] }; controller.abort(); yield { choices: [{ delta: { content: 'late' } }] }; });
  const response = await requestAiCompletion({ messages: [{ role: 'user', content: 'Hello' }], stream: true }, controller.signal);
  await assert.rejects(response.text(), { name: 'AbortError' });
  assert.equal(current.interrupts, 1);
  assert.equal(current.releases, 1);
});


test('perspective decoding enforces the website candidate schema', async () => {
  setup(() => ({ choices: [{ message: { content: '[]' } }] }));
  await requestAiCompletion({ purpose: 'perspective', messages: [{ role: 'user', content: 'Policy packet: {"batch_size":2,"novelty_plan":{"allowed_content_tracks":["small_delight","social_connection"]}}' }] });
  const schema = JSON.parse(current.requests[0].response_format.schema);
  assert.equal(schema.type, 'array');
  assert.equal(schema.maxItems, 1);
  assert.deepEqual(schema.items.properties.content_track.enum, ['small_delight', 'social_connection']);
  assert.equal(schema.items.additionalProperties, false);
});


test('the local model receives displayed memory, voice exclusions, and repair feedback', async () => {
  setup(() => ({ choices: [{ message: { content: '[]' } }] }));
  const memory = { recently_shown: [{ text: '先喝两口水再说。', tone: 'practical_friend', attitude: 'suggesting', expression: 'direct_suggestion' }], topics_on_cooldown: [{ value: 'drink_water', available_after: '2026-11-04T00:00:00Z' }] };
  const packet = { output_language: 'Chinese (Simplified)', batch_size: 4, novelty_plan: { allowed_content_tracks: ['friendly_nudge'], target_content_track: 'friendly_nudge' }, conversation_memory: memory, delivery_plan: { mode: 'acknowledge', allowAction: false } };
  await requestAiCompletion({ purpose: 'perspective', messages: [{ role: 'user', content: 'Render from policy.\n' + JSON.stringify(packet) }], repair_feedback: [{ text: '水杯参与今天', reasons: ['robotic_personification'] }] });
  const prompt = current.requests[0].messages[0].content;
  assert.match(prompt, /工作间隙/);
  assert.match(prompt, /delivery_plan/);
  assert.match(prompt, /acknowledge/);
  assert.match(prompt, /不要总给他安排下一件事/);
  assert.match(prompt, /topics_on_cooldown/);
  assert.match(prompt, /practical_friend/);
  assert.match(prompt, /robotic_personification/);
  assert.match(prompt, /不能只换同义词/);
});
