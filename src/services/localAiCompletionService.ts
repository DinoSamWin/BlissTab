import type { AiCompletionPayload } from './aiTypes';
import { acquireLocalGemma } from './localGemmaService';
export type { AiCompletionPayload, AiMessage } from './aiTypes';

/** Keep the existing JSON / OpenAI SSE contract while generating on this device. */
export async function requestLocalAiCompletion(
  payload: AiCompletionPayload,
  signal?: AbortSignal
): Promise<Response> {
  const { engine, release } = await acquireLocalGemma(signal);
  let cancelled = false;
  const interrupt = () => { cancelled = true; engine.interruptGenerate(); };
  const cleanup = () => { signal?.removeEventListener('abort', interrupt); release(); };
  signal?.addEventListener('abort', interrupt, { once: true });
  try {
    signal?.throwIfAborted();
    // Gemma's chat template expects a user turn. Fold system instructions into it
    // rather than dropping the website's scene/persona/generation constraints.
    const system = payload.messages.filter(message => message.role === 'system').map(message => message.content).join('\n\n');
    const turns = payload.messages.filter(message => message.role !== 'system').map(message => ({ ...message }));
    if (system) {
      if (turns[0]?.role === 'user') turns[0].content = `${system}\n\n${turns[0].content}`;
      else turns.unshift({ role: 'user', content: system });
    }
    if (!turns.length) throw new Error('A prompt is required.');
    if (turns[turns.length - 1].role !== 'user') turns.push({ role: 'user', content: 'Please respond to the instructions above.' });
    let responseFormat: { type: 'json_object'; schema: string } | undefined = payload.response_format
      ? { type: 'json_object', schema: '{}' }
      : undefined;
    if (payload.purpose === 'deep_care') {
      responseFormat = { type: 'json_object', schema: JSON.stringify({
        type: 'object', additionalProperties: false,
        properties: { title: { type: 'string' }, p1: { type: 'string' }, p2: { type: 'string' }, p3: { type: 'string' } },
        required: ['title', 'p1', 'p2', 'p3'],
      }) };
    }
    if (payload.purpose === 'perspective') {
      // Enforce the existing five-field contract at decoding time. A small local
      // model otherwise tends to copy the policy packet or leave JSON unfinished.
      let batchSize = 4;
      let allowedTracks: string[] | undefined;
      let isChinese = false;
      let policy: Record<string, any> | undefined;
      const policyPrompt = payload.messages.find(message => message.role === 'user')?.content || '';
      try {
        const packet = JSON.parse(policyPrompt.slice(policyPrompt.indexOf('{')));
        policy = packet;
        batchSize = Math.max(1, Math.min(8, Number(packet.batch_size) || 4));
        allowedTracks = packet.novelty_plan?.allowed_content_tracks;
        isChinese = /Chinese|中文/i.test(packet.output_language || '');
      } catch { /* The prompt remains authoritative when a custom caller omits a packet. */ }
      if (policy) {
        // All scene/persona/fact/novelty decisions still come from the shared
        // website policy engine. Render that policy compactly for the 1B model;
        // the cloud prompt's example field descriptions confuse smaller models.
        // The deterministic validator keeps the complete cooldown ledger.
        // Send the 1B renderer concepts, not dozens of expiry timestamps and
        // duplicate metadata, to leave room in its 4096-token context window.
        const memory = policy.conversation_memory;
        const compactMemory = memory ? {
          recently_shown: memory.recently_shown?.slice(0, 8).map((entry: any) => ({
            text: entry.text, attitude: entry.attitude, tone: entry.tone, expression: entry.expression,
          })),
          topics_on_cooldown: memory.topics_on_cooldown?.slice(0, 12).map((entry: any) => entry.value),
          meanings_on_cooldown: memory.meanings_on_cooldown?.slice(0, 12).map((entry: any) => entry.value),
          objects_on_cooldown: memory.objects_on_cooldown?.slice(0, 8).map((entry: any) => entry.value),
          avoid_recent_attitudes: memory.avoid_recent_attitudes,
          avoid_recent_expressions: memory.avoid_recent_expressions,
        } : undefined;
        const compactPolicy = {
          language: policy.output_language,
          scene_and_tone: policy.resolved_policy,
          fact_boundary: policy.fact_boundary,
          content_direction: policy.novelty_plan?.target_instruction,
          avoid_recent_texts: memory ? undefined : policy.novelty_plan?.recent_texts_for_surface_dedup_only,
          avoid_meanings: policy.novelty_plan?.avoid_semantic_cores,
          refresh_instruction: policy.manual_refresh_instruction,
          user_themes: policy.user_themes,
          delivery_plan: policy.delivery_plan,
          voice_plan: policy.voice_plan,
          conversation_memory: compactMemory,
          last_rejected_attempt: payload.repair_feedback?.slice(0, 2),
        };
        turns.splice(0, turns.length, { role: 'user', content: isChinese
          ? `你是在用户工作间隙，熟人顺口说的一句话，让他短暂从紧绷的事情里退出来。按delivery_plan的说话方式，只做一件事：接话、换个看法、随口玩笑，或偶尔一个小动作。不要总给他安排下一件事。不要写文案、诗句、标语或心理咨询话术。遵守下面已确定的事实和记忆，只有voice_plan允许时才偶尔试探一句日常状态，猜想不能当事实。\n${JSON.stringify(compactPolicy)}\n用自然简体中文，4到28字，最多60字。口吻参考“欸，手边有水没？喝两口。”，只学口吻，不照抄内容。除tiny_action外，不使用“想……就……”“要是……可以……”“不如去……”安排活动。不必每句建议、安慰或解释道理，也别固定加语气词。页面打开时间不代表一直工作，切换页面不代表焦虑。不要让水杯参与今天、让房间换表情。不解释规则，不编造经历，不催促、不说教，不说加油或深呼吸。记忆里刚说过的话题、劝法、开头都换掉，不能只换同义词。按指定结构返回，text说人话，标签用概括句意的简短英文下划线短语。`
          : `Write one natural, restrained companion sentence using this resolved policy. Do not infer new personal facts.\n${JSON.stringify(compactPolicy)}\nReturn one candidate in the required structure, in the requested language, no more than 90 characters. Tags are short snake_case meanings, not field descriptions.` });
      }
      responseFormat = { type: 'json_object', schema: JSON.stringify({
        type: 'array', minItems: 1, maxItems: policy ? 1 : batchSize,
        items: {
          type: 'object', additionalProperties: false,
          properties: {
            text: { type: 'string', minLength: 4, maxLength: isChinese ? 60 : 90, ...(isChinese ? { pattern: '^[一-鿿，。？、：“”‘’；—…]{4,60}$' } : {}) },
            content_track: { type: 'string', ...(policy?.novelty_plan?.target_content_track ? { enum: [policy.novelty_plan.target_content_track] } : allowedTracks?.length ? { enum: allowedTracks } : {}) },
            semantic_core: { type: 'string' }, action_tag: { type: 'string' }, object_tag: { type: 'string' },
          },
          required: ['text', 'content_track', 'semantic_core', 'action_tag', 'object_tag'],
        },
      }) };
    }
    const request = {
      messages: turns,
      temperature: payload.temperature ?? 0.8,
      max_tokens: Math.min(payload.max_tokens ?? 640, 1024),
      ...(responseFormat ? { response_format: responseFormat } : {}),
    };
    console.debug('[Local AI] Generating', payload.purpose || 'chat', responseFormat?.type || 'text', responseFormat?.schema?.length || 0);
    if (!payload.stream) {
      const result = await engine.chat.completions.create({ ...request, stream: false });
      signal?.throwIfAborted();
      cleanup();
      return Response.json(result, { headers: { 'X-Startly-AI-Provider': 'local-gemma' } });
    }
    const chunks = await engine.chat.completions.create({ ...request, stream: true });
    const encoder = new TextEncoder();
    const body = new ReadableStream<Uint8Array>({
      async start(controller) {
        try {
          for await (const chunk of chunks) {
            signal?.throwIfAborted();
            if (cancelled) break;
            controller.enqueue(encoder.encode(`data: ${JSON.stringify(chunk)}\n\n`));
          }
          if (!cancelled) {
            controller.enqueue(encoder.encode('data: [DONE]\n\n'));
            controller.close();
          } else if (signal?.aborted) {
            controller.error(signal.reason || new DOMException('Aborted', 'AbortError'));
          }
        } catch (error) {
          if (!cancelled || signal?.aborted) controller.error(error);
        } finally {
          cleanup();
        }
      },
      cancel() { interrupt(); },
    });
    return new Response(body, { headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-store',
      'X-Startly-AI-Provider': 'local-gemma',
    } });
  } catch (error) {
    cleanup();
    throw error;
  }
}
