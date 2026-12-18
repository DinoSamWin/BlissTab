import { test } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
let state;
const { outputFiles } = await build({ entryPoints: ['src/services/aiApiService.ts'], bundle: true, write: false, format: 'esm', platform: 'node', plugins: [{ name: 'routing-fixtures', setup(builder) {
  builder.onResolve({filter: /localGemmaService$/}, () => ({path:'status',namespace:'test'}));
  builder.onResolve({filter: /localAiCompletionService$/}, () => ({path:'local',namespace:'test'}));
  builder.onLoad({filter: /.*/,namespace:'test'}, ({path}) => ({contents: path === 'status' ? `export const startLocalAiWarmup = () => globalThis.__routeTest.warmups++; export const getLocalAiStatus = () => ({state:globalThis.__routeTest.status});` : `export async function requestLocalAiCompletion() { globalThis.__routeTest.localCalls++; if(globalThis.__routeTest.failLocal) throw new Error('GPU lost'); return Response.json({local:true}); }`}));
}}]});
const { requestAiCompletion } = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].text).toString('base64')}`);
const payload = {purpose:'perspective',messages:[{role:'user',content:'test'}]};
function setup(status){ state={status,warmups:0,localCalls:0,apiCalls:[]}; globalThis.__routeTest=state; globalThis.fetch=async (...args)=>{state.apiCalls.push(args);return Response.json({api:true});}; }
test('download in progress uses API immediately without waiting for the model',async()=>{setup('loading');assert.deepEqual(await (await requestAiCompletion(payload)).json(),{api:true});assert.equal(state.warmups,1);assert.equal(state.localCalls,0);assert.equal(state.apiCalls[0][0],'/api/ai');});
test('ready model handles the next request without a cloud call',async()=>{setup('ready');assert.deepEqual(await (await requestAiCompletion(payload)).json(),{local:true});assert.equal(state.apiCalls.length,0);});
test('unsupported GPU and lost local inference use the configured API path',async()=>{setup('unavailable');await requestAiCompletion(payload);assert.equal(state.apiCalls.length,1);setup('ready');state.failLocal=true;await requestAiCompletion(payload);assert.equal(state.apiCalls.length,1);});
test('aborted requests never start model loading or cloud inference',async()=>{setup('loading');const controller=new AbortController();controller.abort();await assert.rejects(requestAiCompletion(payload,controller.signal));assert.equal(state.warmups,0);assert.equal(state.apiCalls.length,0);});
test('extension uses the website API and never carries a provider credential',async()=>{setup('loading');globalThis.location={protocol:'chrome-extension:'};try{await requestAiCompletion(payload);assert.equal(state.apiCalls[0][0],'https://www.startlytab.com/api/ai');assert.deepEqual(state.apiCalls[0][1].headers,{'Content-Type':'application/json'});}finally{delete globalThis.location;}});
