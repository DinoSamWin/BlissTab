import { PerspectiveHistory, PerspectivePoolItem } from '../../types';
import { isActionSuggestion, isTentativeStateGuess, describePerspective, historyProfile, memoryCooldownReasons, PERSPECTIVE_COOLDOWNS } from '../perspectiveMemoryService';
import { isTooSimilar } from '../perspectiveService';
import { STARTLY_PROMPT_VERSION } from './generator';
import { PipelineState } from './types';

export interface CandidateValidation {
  valid: boolean;
  reasons: string[];
  score: number;
  item: PerspectivePoolItem;
}

const CLICHE_PATTERNS = [
  /加油/u,
  /深呼吸/u,
  /相信自己/u,
  /你已经(很|做得).*棒/u,
  /不要放弃/u,
  /you('ve| have)? got this/iu,
  /believe in yourself/iu,
  /take a deep breath/iu
];
const VALID_TRACKS = new Set(['A_PHYSICAL', 'B_TIME_ECHO', 'C_EMOTION', 'D_THEME', 'E_QUESTION']);

function sanitizeText(text: string): string {
  return text
    .replace(/^\s*["'“”‘’「」](.*?)["'“”‘’「」]\s*$/u, '$1')
    .replace(/#/g, '')
    .trim();
}

function visibleLength(text: string): number {
  return text.replace(/\[\/?h\]/g, '').replace(/\s/g, '').length;
}

function hasRecentTag(
  history: PerspectiveHistory[],
  key: keyof PerspectiveHistory,
  value: string | undefined,
  lookback: number
): boolean {
  if (!value || value === 'none') return false;
  return history.slice(0, lookback).some(item => item[key] === value);
}

function factBoundaryViolations(text: string, state: PipelineState): string[] {
  const reasons: string[] = [];
  const input = state.input;

  if (input.tabCountBucket === 'unknown' && /(标签页|满屏|这一屏.{0,4}(满|挤)|开着.{0,3}(很多|不少))/u.test(text)) {
    reasons.push('invented_tab_load');
  }
  if (input.tabCountBucket === 'unknown' && /(too many|many|crowded|full).{0,12}(tabs?|screen)|(tabs?|screen).{0,12}(too many|many|crowded|full)/iu.test(text)) {
    reasons.push('invented_tab_load');
  }
  if (
    (!input.audibleStateKnown || !input.hasAudibleTab)
    && /(?:音乐|歌声|背景音|旋律).{0,6}(?:响着|放着|正在|传来)|耳机里.{0,6}(?:响|放)/u.test(text)
  ) {
    reasons.push('invented_audio');
  }
  if (
    (!input.audibleStateKnown || !input.hasAudibleTab)
    && /(?:music|song|background sound|melody).{0,16}(?:playing|on now|coming from)|headphones?.{0,12}(?:playing|sound)/iu.test(text)
  ) {
    reasons.push('invented_audio');
  }
  if (!input.weatherKnown && /(下雨|雨声|阳光|晴天|阴天|天气|风声)/u.test(text)) {
    reasons.push('invented_weather');
  }
  if (!input.weatherKnown && /(rain|sunny|sunshine|cloudy|weather|wind)/iu.test(text)) {
    reasons.push('invented_weather');
  }
  if (
    input.holidayPhase === 'none'
    && input.dayKind !== 'public_holiday'
    && /(假期|放假|节前|节后|返工)/u.test(text)
  ) {
    reasons.push('invented_holiday');
  }
  if (input.holidayPhase === 'none' && input.dayKind !== 'public_holiday' && /(holiday|vacation|back to work)/iu.test(text)) {
    reasons.push('invented_holiday');
  }
  if (input.confirmedWorkStatus !== 'overtime' && /加班/u.test(text)) {
    reasons.push('invented_overtime');
  }
  if (input.confirmedWorkStatus !== 'overtime' && /(overtime|working late)/iu.test(text)) {
    reasons.push('invented_overtime');
  }
  const permittedGuess = state.noveltyPlan.allowStateGuess && isTentativeStateGuess(text) && /[？?]/u.test(text) && !/一定|肯定|总是|看起来|看得出|抑郁|崩溃|焦虑|burned out|must be/iu.test(text);
  if (isTentativeStateGuess(text) && !input.clickedEmotion && !permittedGuess) reasons.push('unplanned_state_guess');
  if (!input.clickedEmotion && !permittedGuess && (/(你|看起来|感觉).{0,4}(焦虑|抑郁|难过|生气|烦躁|崩溃|疲惫|累了)/u.test(text)
    || /你.{0,12}(是不是|一定|肯定|总是).{0,12}(工作|忙|累|疲惫|焦虑|压力|难过)/u.test(text))) {
    reasons.push('invented_emotion');
  }
  if (!input.clickedEmotion && !permittedGuess && /(you|you seem|you look).{0,16}(anxious|tired|exhausted|sad|angry|burned out)/iu.test(text)) {
    reasons.push('invented_emotion');
  }
  if (!input.clickedEmotion && /(刚午睡|睡醒了|你饿了)/u.test(text)) {
    reasons.push('invented_private_state');
  }
  if (!input.clickedEmotion && /(just woke|after your nap|you('re| are) hungry)/iu.test(text)) {
    reasons.push('invented_private_state');
  }
  if (
    input.confirmedWorkStatus !== 'workplace_arrival'
    && /(到公司|办公室|工位)/u.test(text)
  ) {
    reasons.push('invented_workplace_state');
  }
  if (input.confirmedWorkStatus !== 'workplace_arrival' && /(arrived at (the )?(office|work)|at your (office|workstation))/iu.test(text)) {
    reasons.push('invented_workplace_state');
  }
  if (input.confirmedWorkStatus !== 'off_work' && /(刚下班|终于下班了)/u.test(text)) {
    reasons.push('invented_off_work_state');
  }
  if (input.confirmedWorkStatus !== 'off_work' && /(just got off work|just finished work)/iu.test(text)) {
    reasons.push('invented_off_work_state');
  }
  if (/开完会|meeting just ended|after (that|your) meeting/iu.test(text)) reasons.push('invented_meeting_state');

  const isProtectedRestDay = (
    input.dayKind === 'rest_day' || input.dayKind === 'public_holiday'
  ) && !['working', 'overtime', 'workplace_arrival'].includes(input.confirmedWorkStatus || '');
  if (
    isProtectedRestDay
    && /(工作|任务|待办|效率|加班|下班|邮件|项目|截止|进度|办公|会议|职场|上班)/u.test(text)
  ) {
    reasons.push('work_framing_on_rest_day');
  }
  if (
    isProtectedRestDay
    && /\b(work|task|to-?do|productiv(?:e|ity)|overtime|email|project|deadline|office|meeting|career)\b/iu.test(text)
  ) {
    reasons.push('work_framing_on_rest_day');
  }
  return reasons;
}

export function validatePerspectiveCandidate(
  rawItem: PerspectivePoolItem,
  state: PipelineState,
  history: PerspectiveHistory[] = []
): CandidateValidation {
  const item: PerspectivePoolItem = { ...rawItem, text: sanitizeText(rawItem.text || '') };
  const text = item.text;
  const reasons: string[] = [];
  let score = 100;

  if (!text) reasons.push('empty_text');
  if (!state.noveltyPlan.deliveryPlan.allowAction && isActionSuggestion(text)) reasons.push('action_not_planned');
  if (/你(?:一定|肯定|总是)|看得出你|you must be/iu.test(text)) reasons.push('asserted_private_state');
  if (/\r|\n/u.test(text)) reasons.push('multiple_lines');
  if (/[!！]/u.test(text) || (text.match(/[?？]/gu) || []).length > 1) reasons.push('forbidden_punctuation');
  if (/(太大|你可以先|你也可以|给自己|或者说|比如说|所以说|但是|因为|比如|例如|以及)[，。！？?\s]*$/u.test(text)) reasons.push('incomplete_sentence');
  if (/怎么还|你怎么不|你为什么不/u.test(text)) reasons.push('pressuring_question');
  if (/让.{0,12}(参与|加入).{0,6}(今天|此刻|周末)|水杯.{0,12}参与|房间.{0,8}(表情|布景)|时间.{0,8}(署名|香气)|未完成.{0,8}(睡|句号)|光阴.{0,6}交给|认真组成这一刻/u.test(text)) reasons.push('robotic_personification');
  if (/\b\d{1,2}:\d{2}\b|\b(?:[1-9]|1[0-2])\s?(?:a\.?m\.?|p\.?m\.?)\b|\d{1,2}点(?:\d{1,2}分)?/iu.test(text)) {
    reasons.push('exact_clock_time');
  }
  if (CLICHE_PATTERNS.some(pattern => pattern.test(text))) reasons.push('cliche_or_coaching');

  const length = visibleLength(text);
  const isChinese = /[\u3400-\u9fff\uf900-\ufaff]/u.test(text);
  if (/Chinese|中文|^zh(?:-|$)/i.test(state.input.userLanguage)
    && (!isChinese || /[ぁ-ヿ]/u.test(text))) reasons.push('wrong_output_language');
  if (length > state.constraints.maxLengthChars) reasons.push('too_long');
  if (isChinese && length < 4) reasons.push('too_short');
  if (isChinese && (length < 4 || length > 28)) score -= 8;

  reasons.push(...factBoundaryViolations(text, state));

  if (item.environment_fingerprint ? item.environment_fingerprint !== state.environmentFingerprint : item.state_fingerprint && item.state_fingerprint !== state.stateFingerprint) {
    reasons.push('state_fingerprint_mismatch');
  }
  if (item.prompt_version && item.prompt_version !== STARTLY_PROMPT_VERSION) {
    reasons.push('unsupported_prompt_version');
  }

  const contentTrack = item.content_track;
  if (!item.track || !VALID_TRACKS.has(item.track)) reasons.push('missing_or_invalid_track');
  if (!item.state_fingerprint) reasons.push('missing_state_fingerprint');
  if (!item.prompt_version) reasons.push('missing_prompt_version');
  if (contentTrack && !state.noveltyPlan.allowedTracks.includes(contentTrack)) {
    reasons.push('content_track_not_allowed');
  }
  if (!item.semantic_core) reasons.push('missing_semantic_core');
  if (!contentTrack) reasons.push('missing_content_track');
  if (!item.action_tag) reasons.push('missing_action_tag');
  if (!item.object_tag) reasons.push('missing_object_tag');
  // Track rotation is the primary diversity decision. Its bonus must remain
  // larger than the combined soft penalties below, otherwise a generic work
  // line can repeatedly outrank the intended life/curiosity/social direction.
  if (contentTrack === state.noveltyPlan.targetTrack) score += 40;

  const similarityHistory = history.filter(entry => Date.now() - entry.timestamp < PERSPECTIVE_COOLDOWNS.similarText);
  reasons.push(...memoryCooldownReasons(text, item.semantic_core, history));
  const voice = describePerspective(text);
  const recentVoices = history.slice(0, 3).filter(entry => Date.now() - entry.timestamp < PERSPECTIVE_COOLDOWNS.tone).map(historyProfile);
  if (recentVoices.slice(0, 2).every(previous => previous.attitude === voice.attitude) && recentVoices.length >= 2) score -= 18;
  if (recentVoices.some(previous => previous.expression === voice.expression)) score -= 12;
  if (recentVoices.some(previous => previous.opener === voice.opener)) score -= 16;

  if (isTooSimilar(text, similarityHistory, 0.58)) reasons.push('surface_text_duplicate');
  // Compare the entire time-bounded meaning window, not just the last few
  // entries. High refresh counts must not make yesterday's meaning disappear.
  if (hasRecentTag(history.filter(entry => Date.now() - entry.timestamp < PERSPECTIVE_COOLDOWNS.semanticCore), 'semanticCore', item.semantic_core, history.length)) {
    reasons.push('semantic_core_duplicate');
  }
  if (hasRecentTag(history.filter(entry => Date.now() - entry.timestamp < PERSPECTIVE_COOLDOWNS.object), 'metaphorTag', item.metaphor_tag, 10)) reasons.push('metaphor_duplicate');
  if (hasRecentTag(history.filter(entry => Date.now() - entry.timestamp < PERSPECTIVE_COOLDOWNS.object), 'openerTag', item.opener_tag, 5)) reasons.push('opener_duplicate');
  if (hasRecentTag(history.filter(entry => Date.now() - entry.timestamp < PERSPECTIVE_COOLDOWNS.object), 'sentenceShape', item.sentence_shape, 4)) score -= 8;
  if (hasRecentTag(history.filter(entry => Date.now() - entry.timestamp < PERSPECTIVE_COOLDOWNS.object), 'actionTag', item.action_tag, 6)) score -= 6;
  if (hasRecentTag(history.filter(entry => Date.now() - entry.timestamp < PERSPECTIVE_COOLDOWNS.object), 'objectTag', item.object_tag, 4)) score -= 4;

  return {
    valid: reasons.length === 0,
    reasons,
    score,
    item
  };
}

export function selectBestCandidate(
  items: PerspectivePoolItem[],
  state: PipelineState,
  history: PerspectiveHistory[] = []
): { selected?: PerspectivePoolItem; accepted: PerspectivePoolItem[]; rejected: CandidateValidation[] } {
  const reports = items.map(item => validatePerspectiveCandidate(item, state, history));
  const acceptedReports = reports
    .filter(report => report.valid)
    .sort((a, b) => b.score - a.score);
  return {
    selected: acceptedReports[0]?.item,
    accepted: acceptedReports.map(report => report.item),
    rejected: reports.filter(report => !report.valid)
  };
}
