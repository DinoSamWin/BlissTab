import type { PerspectiveHistory, PerspectiveMemoryProfile } from '../types';

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
export const PERSPECTIVE_COOLDOWNS = {
  exactText: 30 * DAY,
  similarText: 7 * DAY,
  semanticCore: 7 * DAY,
  topic: 2 * DAY,
  object: 12 * HOUR,
  expression: 3 * HOUR,
  tone: HOUR,
} as const;

// App-owned concepts catch paraphrases even when a small model invents a new
// semantic_core tag. Old history without metadata is classified in the same way.
const TOPICS: Array<[string, RegExp]> = [
  ['drink_water', /喝.{0,3}水|有.{0,4}水|喝两口|水杯|杯子|杯水|水壶|饮水|补水|口水|drink.{0,12}water|hydrat/iu],
  ['food', /吃饭|午饭|晚饭|早餐|早饭|午餐|晚餐|饭点|一顿饭|吃碗|想吃|吃什么|吃的|meal|lunch|dinner|breakfast/iu],
  ['small_treat', /零食|甜点|甜品|小吃|小蛋糕|snack|dessert|treat/iu],
  ['coffee_tea', /咖啡|茶|饮料|coffee|tea\b/iu],
  ['eye_break', /眼睛|目光|看.{0,4}(远|窗外)|望.{0,4}窗|远处|look.{0,8}(away|outside)|eyes/iu],
  ['move_body', /站起来|起身|走几步|伸.{0,3}(腰|腿|手)|肩膀|脖子|椅子|stretch|stand up|shoulder/iu],
  ['walk_outside', /出门|散步|附近.{0,4}(路|走)|走一圈|逛|公园|walk|wander/iu],
  ['human_connection', /朋友|熟悉的人|发.{0,5}(消息|问候)|分享|聊.{0,4}(天|两句)|家人|friend|message|hello/iu],
  ['music', /听.{0,4}歌|放.{0,4}歌|音乐|歌单|首歌|music|song/iu],
  ['reading', /看.{0,3}书|翻.{0,4}(书|页)|书店|本书|book|read/iu],
  ['film', /电影|追剧|剧集|film|movie/iu],
  ['curiosity', /好奇|好玩|有趣|查一查|新鲜|兴趣|研究|hobby|curious|curiosity/iu],
  ['tidy_space', /桌面|收拾|整理|摆正|空地方|tidy|desk/iu],
  ['unfinished_work', /未完成|没做完|做不完|做完|剩下的|待办|任务|明天.{0,4}(做|处理)|unfinished|task|to.do/iu],
  ['self_pressure', /证明|满分|完美|能干|够好|表现|自责|怪自己|perfect|prove|blame/iu],
  ['emotion_company', /难过|委屈|生气|焦虑|着急|心情|好受|sad|angry|anxious|feeling/iu],
  ['rest_sleep', /休息|睡.{0,3}(觉|会)|早点睡|躺.{0,2}会|rest\b|sleep/iu],
];

export function isActionSuggestion(text: string): boolean {
  return /(?:喝两口|换个姿势|放一首|放首|找.{0,6}(?:熟人|朋友)|不如|试试|可以先|先.{0,8}(?:喝|看|做|放|找|走|挑|换)|(?:要是|如果|想).{0,20}(?:就|可以)|(?:喝|听|放|歇|坐|逛|走|看看|换|挑|找).{0,8}(?:吧|呗)|try |how about|you could)/iu.test(text);
}

export type DeliveryMode = 'acknowledge' | 'perspective' | 'playful' | 'casual' | 'tiny_action';
export function buildDeliveryPlan(history: PerspectiveHistory[], now = Date.now()) {
  const recent = history.filter(entry => entry.timestamp <= now && now - entry.timestamp < DAY)
    .sort((a, b) => b.timestamp - a.timestamp);
  const cycle: DeliveryMode[] = ['acknowledge', 'playful', 'perspective', 'casual', 'tiny_action'];
  let mode = cycle[recent.length % cycle.length];
  if (mode === 'tiny_action' && recent.slice(0, 2).some(entry => isActionSuggestion(entry.text))) mode = 'casual';
  return { mode, allowAction: mode === 'tiny_action', rule: 'Rotate the conversational purpose, not merely the object. Acknowledge and perspective are the two grounded slots in each five-turn cycle; use verified context without claiming feelings. Other slots let the conversation breathe. No obligatory advice.' };
}

// A question about an object (有水没) is not a guess about the person.
export function isTentativeStateGuess(text: string): boolean {
  return /(?:是不是|会不会|看起来|感觉你|看你|猜你|想必|你一定|你肯定|看得出你)|(?:还没忙完|还在忙|有点累|累了|困了|走神了|没睡醒|心情不好|有心事|饿了).{0,8}[？?]|(?:still busy|feeling tired|you seem|you must be)/iu.test(text);
}

export function canOfferStateGuess(history: PerspectiveHistory[], now = Date.now()): boolean {
  return !history.filter(entry => entry.timestamp <= now && now - entry.timestamp < DAY)
    .sort((a, b) => b.timestamp - a.timestamp).slice(0, 4)
    .some(entry => isTentativeStateGuess(entry.text));
}

export function normalizePerspectiveText(text: string): string {
  return text.replace(/\[\/?h\]/g, '').toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, '');
}

const profileCache = new Map<string, PerspectiveMemoryProfile>();

export function describePerspective(text: string): PerspectiveMemoryProfile {
  const cached = profileCache.get(text);
  if (cached) return cached;
  const topics = TOPICS.filter(([, pattern]) => pattern.test(text)).map(([name]) => name);
  const question = /[?？]/u.test(text);
  const conditional = /^(要是|如果|手边.*的话|有空的话|想.*的话|if\b)/iu.test(text);
  const permission = /不用|不必|也可以|没关系|也没事|也行|不需要|no need|don't have to/iu.test(text);
  const suggestion = /不如|试试|可以|先|挑|找|喝|看看|翻|放首|要不要|try\b|how about/iu.test(text);
  const supportive = /陪你|站你这边|听你说|不用解释|难过|委屈|别怪自己|with you/iu.test(text);
  const playful = /哈哈|笑|好笑|吐槽|逗|离谱|funny|laugh/iu.test(text);
  const profile = {
    topics,
    attitude: supportive ? 'listening' : permission ? 'reassuring' : suggestion ? 'suggesting' : 'sharing',
    tone: playful ? 'light_humor' : supportive ? 'warm_company' : question ? 'casual_checkin' : suggestion ? 'practical_friend' : 'plainspoken',
    expression: question ? 'question_then_reply' : conditional ? 'conditional_invitation' : /^想.+就/u.test(text) ? 'wish_then_invitation' : /不是.+是/u.test(text) ? 'not_x_but_y' : permission ? 'permission_statement' : suggestion ? 'direct_suggestion' : 'plain_observation',
    opener: normalizePerspectiveText(text).slice(0, /[\u3400-\u9fff]/u.test(text) ? 4 : 16),
  };
  if (profileCache.size >= 2048) profileCache.delete(profileCache.keys().next().value!);
  profileCache.set(text, profile);
  return profile;
}

export function historyProfile(entry: PerspectiveHistory): PerspectiveMemoryProfile {
  // Recompute from actual text so legacy/misclassified model labels cannot hide
  // a repeated subject. The ledger also persists this profile for inspection.
  return describePerspective(entry.text);
}

export function memoryCooldownReasons(
  text: string,
  semanticCore: string | undefined,
  history: PerspectiveHistory[],
  now = Date.now(),
): string[] {
  const normalized = normalizePerspectiveText(text);
  const profile = describePerspective(text);
  const reasons = new Set<string>();
  if (isActionSuggestion(text) && history.filter(entry => entry.timestamp <= now && now - entry.timestamp < DAY).sort((a, b) => b.timestamp - a.timestamp).slice(0, 2).some(entry => isActionSuggestion(entry.text))) reasons.add('action_suggestion_streak');
  if (isTentativeStateGuess(text) && !canOfferStateGuess(history, now)) reasons.add('state_guess_cooldown');
  for (const entry of history) {
    const age = now - entry.timestamp;
    if (age < 0 || age >= PERSPECTIVE_COOLDOWNS.exactText) continue;
    if (normalized === normalizePerspectiveText(entry.text)) reasons.add('exact_text_cooldown');
    if (age < PERSPECTIVE_COOLDOWNS.semanticCore && semanticCore && !/^(none|generated|unknown)$/i.test(semanticCore) && semanticCore === entry.semanticCore) {
      reasons.add('semantic_core_cooldown');
    }
    if (age < PERSPECTIVE_COOLDOWNS.topic) {
      const previous = historyProfile(entry);
      if (profile.topics.some(topic => previous.topics.includes(topic))) reasons.add('topic_cooldown');
    }
  }
  return [...reasons];
}

export function buildConversationMemory(history: PerspectiveHistory[], now = Date.now()) {
  const recent = history.filter(entry => entry.timestamp <= now && now - entry.timestamp < PERSPECTIVE_COOLDOWNS.exactText)
    .sort((left, right) => right.timestamp - left.timestamp);
  const topicExpiry = new Map<string, number>();
  const meaningExpiry = new Map<string, number>();
  const objectExpiry = new Map<string, number>();
  for (const entry of recent) {
    if (now - entry.timestamp < PERSPECTIVE_COOLDOWNS.topic) {
      for (const topic of historyProfile(entry).topics) topicExpiry.set(topic, Math.max(topicExpiry.get(topic) || 0, entry.timestamp + PERSPECTIVE_COOLDOWNS.topic));
    }
    if (entry.semanticCore && now - entry.timestamp < PERSPECTIVE_COOLDOWNS.semanticCore) meaningExpiry.set(entry.semanticCore, Math.max(meaningExpiry.get(entry.semanticCore) || 0, entry.timestamp + PERSPECTIVE_COOLDOWNS.semanticCore));
    if (entry.objectTag && entry.objectTag !== 'none' && now - entry.timestamp < PERSPECTIVE_COOLDOWNS.object) objectExpiry.set(entry.objectTag, Math.max(objectExpiry.get(entry.objectTag) || 0, entry.timestamp + PERSPECTIVE_COOLDOWNS.object));
  }
  const cooldowns = (map: Map<string, number>) => [...map].slice(0, 24).map(([value, until]) => ({ value, available_after: new Date(until).toISOString() }));
  return {
    rule: 'These were actually shown, including local fallbacks. Avoid the same sentence, paraphrase, topic, advice, attitude and opening. Pick another subject while a cooldown is active. After expiry a topic may return with fresh wording; it is not banned forever.',
    cooldown_days: { same_sentence: 30, same_meaning: 7, same_topic: 2 },
    topics_on_cooldown: cooldowns(topicExpiry),
    meanings_on_cooldown: cooldowns(meaningExpiry),
    objects_on_cooldown: cooldowns(objectExpiry),
    recently_shown: recent.slice(0, 8).map(entry => ({
      text: entry.text, shown_at: new Date(entry.timestamp).toISOString(),
      ...historyProfile(entry), semantic_core: entry.semanticCore, content_track: entry.contentTrack,
    })),
    avoid_recent_attitudes: [...new Set(recent.slice(0, 3).filter(entry => now - entry.timestamp < PERSPECTIVE_COOLDOWNS.tone).map(entry => historyProfile(entry).attitude))],
    avoid_recent_expressions: [...new Set(recent.slice(0, 3).filter(entry => now - entry.timestamp < PERSPECTIVE_COOLDOWNS.expression).map(entry => historyProfile(entry).expression))],
  };
}


/** Diagnostic ledger of generated candidates; distinct from actually shown history. */
export function recordPerspectiveAttempt(text: string, semanticCore: string | undefined, reasons: string[]): void {
  try {
    const key = 'startlytab_perspective_attempts_v1';
    const stored = JSON.parse(localStorage.getItem(key) || '[]');
    const previous = Array.isArray(stored) ? stored : [];
    const now = Date.now();
    localStorage.setItem(key, JSON.stringify([
      { text, semanticCore, timestamp: now, accepted: reasons.length === 0, reasons, memoryProfile: describePerspective(text) },
      ...previous.filter(entry => Number.isFinite(entry?.timestamp) && now - entry.timestamp < 7 * DAY),
    ].slice(0, 200)));
  } catch { /* A full or disabled local store must not interrupt the page. */ }
}
