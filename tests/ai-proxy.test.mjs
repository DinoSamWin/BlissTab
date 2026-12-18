import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const bundle=await build({entryPoints:['server/aiProxy.ts'],bundle:true,write:false,format:'esm',platform:'node'});
const {handleAiRequest}=await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`);
const payload={purpose:'perspective',messages:[{role:'system',content:'You are StartlyTab, a one-line companion.'},{role:'user',content:'Render candidates.\n'+JSON.stringify({prompt_version:'workday-companion-v2.2.0',batch_size:1})}],max_tokens:200};
const req=(body=payload,origin='https://www.startlytab.com')=>new Request('https://www.startlytab.com/api/ai',{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify(body)});
test('proxy rejects unauthorized origins and invalid prompt contracts',async()=>{assert.equal((await handleAiRequest(req(payload,'https://untrusted.example'))).status,403);assert.equal((await handleAiRequest(req({...payload,messages:[{role:'user',content:'arbitrary'}]}))).status,400);});
test('missing server credential is a controlled 503',async()=>{const saved={};for(const key of ['DEEPSEEK_API_KEY','SILICONFLOW_API_KEY','ZHIPUAI_API_KEY']){saved[key]=process.env[key];delete process.env[key];}try{assert.equal((await handleAiRequest(req())).status,503);}finally{for(const [k,v] of Object.entries(saved))if(v!==undefined)process.env[k]=v;}});
test('API retains the current policy, bounded repair feedback, and server-only authentication',async()=>{const savedKey=process.env.DEEPSEEK_API_KEY;const savedFetch=globalThis.fetch;process.env.DEEPSEEK_API_KEY='fixture-server-only';let upstream;globalThis.fetch=async (url,options)=>{upstream={url,options};return Response.json({choices:[{message:{content:'[]'}}]});};try{const response=await handleAiRequest(req({...payload,repair_feedback:[{text:'bad line',reasons:['action_not_planned']}]}));assert.equal(response.status,200);assert.equal(response.headers.get('X-Startly-AI-Provider'),'deepseek');assert.equal(upstream.options.headers.Authorization,'Bearer fixture-server-only');assert.match(JSON.parse(upstream.options.body).messages[1].content,/action_not_planned/);assert.doesNotMatch(await response.text(),/fixture-server-only/);}finally{globalThis.fetch=savedFetch;if(savedKey===undefined)delete process.env.DEEPSEEK_API_KEY;else process.env.DEEPSEEK_API_KEY=savedKey;}});

test('alternate credentials never enable cloud failover', async () => {
  const keys = ['DEEPSEEK_API_KEY', 'SILICONFLOW_API_KEY', 'ZHIPUAI_API_KEY'];
  const saved = Object.fromEntries(keys.map(key => [key, process.env[key]]));
  const savedFetch = globalThis.fetch;
  const calls = [];
  process.env.SILICONFLOW_API_KEY = 'unused-fixture';
  process.env.ZHIPUAI_API_KEY = 'unused-fixture';
  delete process.env.DEEPSEEK_API_KEY;
  globalThis.fetch = async url => {
    calls.push(String(url));
    return Response.json({error: 'Insufficient Balance'}, {status: 402});
  };
  try {
    assert.equal((await handleAiRequest(req())).status, 503);
    assert.equal(calls.length, 0);
    process.env.DEEPSEEK_API_KEY = 'fixture-deepseek';
    assert.equal((await handleAiRequest(req())).status, 402);
    assert.equal(calls.length, 1);
    assert.equal(new URL(calls[0]).hostname, 'api.deepseek.com');
  } finally {
    globalThis.fetch = savedFetch;
    for (const key of keys) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
  }
});
