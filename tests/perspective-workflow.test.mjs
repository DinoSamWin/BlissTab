import { test } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';

const store = new Map();
globalThis.localStorage = {
  getItem: key => store.get(key) || null,
  setItem: (key, value) => store.set(key, value),
  removeItem: key => store.delete(key),
};
const result = await build({ entryPoints: ['src/services/geminiService.ts'], bundle: true, write: false, format: 'esm', platform: 'node', plugins: [{
  name: 'fake-local-completion', setup(builder) {
    builder.onResolve({ filter: /aiApiService$/ }, () => ({ path: 'completion', namespace: 'test' }));
    builder.onLoad({ filter: /.*/, namespace: 'test' }, () => ({ contents: `
      export async function requestAiCompletion(payload) {
        const state = globalThis.__startlyWorkflowTest;
        state.requests.push(payload);
        const packet = JSON.parse(payload.messages[1].content.split('\\n').slice(1).join('\\n'));
        const text = state.requests.length === 1 || state.rejectAll
          ? (state.firstCandidate || '水杯如果在手边，让它也参与一下今天。')
          : '碰上难弄的，本来就没那么利索嘛。';
        const content = JSON.stringify([{text, content_track: packet.novelty_plan.target_content_track, semantic_core: 'take_a_water_break', action_tag: 'take_water', object_tag: 'water_cup'}]);
        const chunk = {choices:[{delta:{content}}]};
        return new Response('data: ' + JSON.stringify(chunk) + '\\n\\ndata: [DONE]\\n\\n');
      }
    ` }));
  }
}] });
const { generateSnippet } = await import(`data:text/javascript;base64,${Buffer.from(result.outputFiles[0].text).toString('base64')}`);
const context = () => ({ local_time: '15:30', local_date: '2026-11-02', timezone: 'Asia/Shanghai', weekday: 1, is_weekend: false, day_kind: 'workday', session_count_today: 1, minutes_since_last: 30, late_night_streak: 0, language: 'Chinese (Simplified)', recent_history: [], allow_context_sensing: false, bypassPool: true });

test('a robotic candidate is rejected, rewritten once with feedback, and never logged as displayed', async () => {
  store.clear();
  globalThis.__startlyWorkflowTest = { requests: [], rejectAll: false };
  const output = await generateSnippet(context());
  assert.equal(output.text, '碰上难弄的，本来就没那么利索嘛。');
  const requests = globalThis.__startlyWorkflowTest.requests;
  assert.equal(requests.length, 2);
  assert.ok(requests[1].repair_feedback[0].reasons.includes('robotic_personification'));
  const attempts = JSON.parse(store.get('startlytab_perspective_attempts_v1'));
  assert.equal(attempts.length, 2);
  assert.equal(attempts[0].accepted, true);
  assert.equal(attempts[1].accepted, false);
  assert.equal(store.has('focus_tab_perspective_history'), false);
});

test('failed repair falls back to conversational local copy after two attempts', async () => {
  store.clear();
  globalThis.__startlyWorkflowTest = { requests: [], rejectAll: true };
  const output = await generateSnippet(context());
  assert.equal(globalThis.__startlyWorkflowTest.requests.length, 2);
  assert.ok(output.text.length >= 10);
  assert.doesNotMatch(output.text, /参与一下今天|房间.{0,8}表情/);
  assert.ok(JSON.parse(store.get('startlytab_perspective_attempts_v1')).every(entry => !entry.accepted));
});


test('a non-action turn rejects another activity assignment and repairs its purpose', async () => {
  store.clear();
  globalThis.__startlyWorkflowTest = { requests: [], rejectAll: false, firstCandidate: '想听什么歌？放一首呗。' };
  const output = await generateSnippet(context());
  assert.equal(output.text, '碰上难弄的，本来就没那么利索嘛。');
  assert.ok(globalThis.__startlyWorkflowTest.requests[1].repair_feedback[0].reasons.includes('action_not_planned'));
  assert.equal(store.has('focus_tab_perspective_history'), false);
});
