import { describePerspective, memoryCooldownReasons } from '../perspectiveMemoryService';
import { ConfirmedWorkStatus, PerspectiveHistory, PerspectivePoolItem } from '../../types';
import { selectBestCandidate, validatePerspectiveCandidate } from './candidateValidator';
import { STARTLY_PROMPT_VERSION } from './generator';
import { BaseTimeScene, PipelineState, SceneModifier } from './types';

type Template = Pick<
  PerspectivePoolItem,
  'text' | 'content_track' | 'semantic_core' | 'action_tag' | 'object_tag' | 'metaphor_tag' | 'opener_tag' | 'sentence_shape'
>;

const BASE_ZH: Record<BaseTimeScene, Template[]> = {
  early_buffer: [
    { text: '天还早，先缓一缓，等你想好了再开始。', content_track: 'permission_pause', semantic_core: 'early_day_can_load_slowly', action_tag: 'delay_full_start', object_tag: 'day', metaphor_tag: 'loading_the_self', opener_tag: 'early_time_observation', sentence_shape: 'observation_plus_permission' },
    { text: '还早呢，再坐会儿呗。', content_track: 'life_boundary', semantic_core: 'early_buffer_belongs_to_self', action_tag: 'keep_buffer', object_tag: 'morning_gap', metaphor_tag: 'time_as_personal_space', opener_tag: 'early_gap', sentence_shape: 'time_reallocation' }
  ],
  arrival_buffer: [
    { text: '刚开始的话，先看看今天想做什么，不急。', content_track: 'playful_boundary', semantic_core: 'do_not_load_whole_day', action_tag: 'delay_full_day', object_tag: 'day', metaphor_tag: 'day_as_luggage', opener_tag: 'day_opening', sentence_shape: 'observation_plus_light_instruction' },
    { text: '还没进入状态也正常，先慢慢来。', content_track: 'object_humor', semantic_core: 'mind_can_arrive_later', action_tag: 'delay_mental_start', object_tag: 'mind', metaphor_tag: 'mind_clocking_in', opener_tag: 'person_arrived', sentence_shape: 'contrast_plus_permission' }
  ],
  morning_sustained: [
    { text: '上午要是有好几件事，先挑一件看就行。', content_track: 'grounded_observation', semantic_core: 'morning_tasks_need_not_crowd', action_tag: 'reduce_scope', object_tag: 'current_tasks', metaphor_tag: 'tasks_crowding_forward', opener_tag: 'morning_in_progress', sentence_shape: 'observation_plus_containment' },
    { text: '有几件事要做的话，先选你最清楚的那件。', content_track: 'playful_boundary', semantic_core: 'one_item_without_queue', action_tag: 'keep_one_item', object_tag: 'tasks', metaphor_tag: 'tasks_as_queue', opener_tag: 'single_scope', sentence_shape: 'micro_action_plus_joke' }
  ],
  pre_lunch_transition: [
    { text: '快到午饭时间了，先想想一会儿吃什么。', content_track: 'playful_boundary', semantic_core: 'task_competes_with_meal', action_tag: 'release_current_task', object_tag: 'lunch', metaphor_tag: 'competing_for_seat', opener_tag: 'approaching_meal', sentence_shape: 'observation_plus_joke' },
    { text: '要是还在忙，吃饭时就先把那件事放一放。', content_track: 'life_boundary', semantic_core: 'unfinished_work_stays_off_table', action_tag: 'leave_work_before_meal', object_tag: 'table', metaphor_tag: 'carrying_unfinished_work', opener_tag: 'unfinished_morning', sentence_shape: 'boundary_statement' }
  ],
  midday_release: [
    { text: '到中午了，要吃饭的话就好好吃，别赶。', content_track: 'life_boundary', semantic_core: 'meal_is_not_task_gap', action_tag: 'legitimize_meal', object_tag: 'lunch', metaphor_tag: 'meal_inside_day', opener_tag: 'meal_reframe', sentence_shape: 'negation_plus_reframe' },
    { text: '午饭想吃点什么，挑个自己喜欢的就行。', content_track: 'object_humor', semantic_core: 'meal_needs_no_meaning', action_tag: 'drop_meaning', object_tag: 'meal', metaphor_tag: 'meaning_as_schedule', opener_tag: 'midday_permission', sentence_shape: 'permission_plus_dry_humor' }
  ],
  post_lunch_reentry: [
    { text: '下午刚开始，先挑个不费劲的小事做吧。', content_track: 'playful_boundary', semantic_core: 'afternoon_mind_loads_gradually', action_tag: 'delay_full_capacity', object_tag: 'mind', metaphor_tag: 'mind_as_battery', opener_tag: 'afternoon_return', sentence_shape: 'observation_plus_permission' },
    { text: '午后要是还没想好，就先看看手头这一页。', content_track: 'sensory_reset', semantic_core: 'afternoon_visual_reentry', action_tag: 'soft_visual_reentry', object_tag: 'current_page', metaphor_tag: 'clarity_arriving', opener_tag: 'afternoon_permission', sentence_shape: 'permission_plus_micro_action' }
  ],
  afternoon_stretch: [
    { text: '下午了，想换换注意力的话，可以看看远处。', content_track: 'sensory_reset', semantic_core: 'brief_visual_exit_from_work', action_tag: 'look_away', object_tag: 'gaze', metaphor_tag: 'gaze_removed_from_work', opener_tag: 'afternoon_progress', sentence_shape: 'observation_plus_micro_action' },
    { text: '有事在做的话也别急，按你自己的速度来。', content_track: 'playful_boundary', semantic_core: 'attention_may_sit_down', action_tag: 'soften_attention', object_tag: 'attention', metaphor_tag: 'attention_standing', opener_tag: 'work_can_continue', sentence_shape: 'contrast_plus_personification' }
  ],
  closing_runway: [
    { text: '快到收尾的时候了，没做完的记一下就好。', content_track: 'grounded_observation', semantic_core: 'unfinished_work_need_not_crowd_close', action_tag: 'contain_unfinished_work', object_tag: 'unfinished_tasks', metaphor_tag: 'tasks_crowding_close', opener_tag: 'day_near_close', sentence_shape: 'observation_plus_containment' },
    { text: '临近下班，要是又来新事，先看看能不能明天做。', content_track: 'object_humor', semantic_core: 'closing_time_not_for_everything', action_tag: 'refuse_new_scope', object_tag: 'world', metaphor_tag: 'moving_world_into_close', opener_tag: 'before_work_end', sentence_shape: 'time_statement_plus_humor' }
  ],
  evening_transition: [
    { text: '到晚上了，有空的话，做点自己喜欢的吧。', content_track: 'life_boundary', semantic_core: 'evening_time_returns_to_self', action_tag: 'keep_evening_time', object_tag: 'remaining_time', metaphor_tag: 'time_returned_to_self', opener_tag: 'day_reached_evening', sentence_shape: 'observation_plus_reallocation' },
    { text: '要是工作告一段落了，晚上就换点别的事情做。', content_track: 'playful_boundary', semantic_core: 'evening_not_on_duty_for_work', action_tag: 'leave_work_in_day', object_tag: 'evening', metaphor_tag: 'evening_on_duty', opener_tag: 'work_can_stay', sentence_shape: 'permission_plus_joke' }
  ],
  late_evening_boundary: [
    { text: '这么晚还在看网页，先看看自己想找点什么。', content_track: 'permission_pause', semantic_core: 'late_browser_needs_no_explanation', action_tag: 'drop_self_explanation', object_tag: 'browser', metaphor_tag: 'none', opener_tag: 'late_time_observation', sentence_shape: 'observation_plus_permission' },
    { text: '晚上看点啥好呢，搞笑的怎么样。', content_track: 'playful_boundary', semantic_core: 'late_attention_is_expensive', action_tag: 'limit_demands', object_tag: 'attention', metaphor_tag: 'attention_as_currency', opener_tag: 'evening_attention', sentence_shape: 'metaphor_plus_boundary' }
  ],
  night_guard: [
    { text: '挺晚了，明天再琢磨呗。', content_track: 'permission_pause', semantic_core: 'night_questions_can_wait', action_tag: 'leave_answers', object_tag: 'screen_tasks', metaphor_tag: 'none', opener_tag: 'deep_night', sentence_shape: 'observation_plus_permission' },
    { text: '要是今天还没做完，先记下下一步再睡。', content_track: 'unexpected_perspective', semantic_core: 'unfinished_state_survives_night', action_tag: 'allow_unfinished', object_tag: 'tomorrow', metaphor_tag: 'tomorrow_knows_way_back', opener_tag: 'day_can_stop', sentence_shape: 'permission_plus_perspective' }
  ]
};

const OVERRIDE_ZH: Partial<Record<PipelineState['sceneResolution']['scene'], Template[]>> = {
  quiet_return: [
    { text: '回来啦，先看你原来想找的那件东西。', content_track: 'grounded_observation', semantic_core: 'return_without_full_speed', action_tag: 'soft_reentry', object_tag: 'current_page', metaphor_tag: 'rhythm_as_connection', opener_tag: 'just_returned', sentence_shape: 'observation_plus_permission' }
  ],
  overloaded_browser: [
    { text: '开着的页面有点多，先留你现在要看的那个吧。', content_track: 'playful_boundary', semantic_core: 'open_items_need_not_crowd', action_tag: 'reduce_scope', object_tag: 'open_items', metaphor_tag: 'items_crowding_forward', opener_tag: 'open_items_observation', sentence_shape: 'observation_plus_containment' }
  ],
  refresh_loop: [
    { text: '这句不合心意也没事，咱们换个话题。', content_track: 'playful_boundary', semantic_core: 'line_mismatch_invites_screen_break', action_tag: 'brief_screen_exit', object_tag: 'screen', metaphor_tag: 'airing_the_screen', opener_tag: 'line_not_landed', sentence_shape: 'observation_plus_light_action' }
  ]
};

const MODIFIER_ZH: Partial<Record<SceneModifier, Template[]>> = {
  monday_return: [
    { text: '又到周一了，先按自己的节奏慢慢来。', content_track: 'playful_boundary', semantic_core: 'monday_is_one_calendar_step', action_tag: 'soften_week_start', object_tag: 'calendar', metaphor_tag: 'self_as_tightened_object', opener_tag: 'monday_reframe', sentence_shape: 'reframe_plus_permission' }
  ],
  friday_release: [
    { text: '周五了，要是还在忙，先看看哪件最要紧。', content_track: 'life_boundary', semantic_core: 'friday_need_not_hold_everything', action_tag: 'leave_scope_for_later', object_tag: 'friday', metaphor_tag: 'day_as_container', opener_tag: 'friday_progress', sentence_shape: 'observation_plus_boundary' }
  ],
  soft_weekend: [
    { text: '周末嘛，临时起意也挺好。', content_track: 'permission_pause', semantic_core: 'weekend_needs_no_progress_report', action_tag: 'allow_slow_day', object_tag: 'weekend', metaphor_tag: 'day_as_lived_time', opener_tag: 'weekend_permission', sentence_shape: 'permission_plus_reframe' }
  ],
  public_holiday: [
    { text: '放假了，去做点你一直想做的小事吧。', content_track: 'life_boundary', semantic_core: 'holiday_returns_time', action_tag: 'keep_personal_time', object_tag: 'holiday', metaphor_tag: 'time_returned', opener_tag: 'holiday_role', sentence_shape: 'negation_plus_reframe' }
  ],
  adjusted_workday: [
    { text: '碰上调休是有点绕，今天就按自己的节奏来。', content_track: 'playful_boundary', semantic_core: 'adjusted_workday_needs_less_self_pressure', action_tag: 'drop_self_pressure', object_tag: 'adjusted_workday', metaphor_tag: 'calendar_as_tangle', opener_tag: 'adjusted_day_observation', sentence_shape: 'observation_plus_boundary' }
  ],
  pre_holiday: [
    { text: '快放假了，有没有一家你想去吃的小店？', content_track: 'object_humor', semantic_core: 'holiday_visible_ahead', action_tag: 'acknowledge_anticipation', object_tag: 'calendar', metaphor_tag: 'holiday_waving', opener_tag: 'holiday_ahead', sentence_shape: 'observation_plus_joke' }
  ],
  holiday_start: [
    { text: '假期才开始，先做一件自己想做的事情。', content_track: 'life_boundary', semantic_core: 'holiday_start_needs_no_schedule', action_tag: 'leave_holiday_open', object_tag: 'holiday_start', metaphor_tag: 'ease_as_schedule', opener_tag: 'holiday_just_started', sentence_shape: 'observation_plus_permission' }
  ],
  holiday_middle: [
    { text: '假期过到一半，剩下几天想怎么过就怎么过。', content_track: 'permission_pause', semantic_core: 'holiday_middle_needs_no_audit', action_tag: 'stay_with_today', object_tag: 'holiday_middle', metaphor_tag: 'holiday_as_ledger', opener_tag: 'holiday_midpoint', sentence_shape: 'observation_plus_reframe' }
  ],
  holiday_end: [
    { text: '假期快结束了，今天想玩就再玩一会儿。', content_track: 'life_boundary', semantic_core: 'holiday_end_does_not_start_tomorrow', action_tag: 'keep_last_holiday_time', object_tag: 'tomorrow', metaphor_tag: 'starting_tomorrow_early', opener_tag: 'holiday_near_end', sentence_shape: 'observation_plus_boundary' }
  ],
  post_holiday: [
    { text: '假期后刚回来，先处理一件你最清楚的事。', content_track: 'grounded_observation', semantic_core: 'post_holiday_rhythm_returns_gradually', action_tag: 'soft_reentry', object_tag: 'daily_rhythm', metaphor_tag: 'rhythm_returning_to_place', opener_tag: 'after_holiday', sentence_shape: 'permission_plus_reentry' }
  ],
  possible_work_overhang: [
    { text: '白天要是有没忙完的，先记下来，晚上再决定。', content_track: 'life_boundary', semantic_core: 'work_overhang_need_not_fill_evening', action_tag: 'leave_work_for_later', object_tag: 'evening', metaphor_tag: 'work_at_screen_edge', opener_tag: 'daytime_work_lingers', sentence_shape: 'observation_plus_boundary' }
  ]
};

const REST_DAY_ZH: Template[] = [
  { text: '有空去附近走走吧，想喝咖啡就顺路买一杯。', content_track: 'leisure_outing', semantic_core: 'walk_with_favorite_coffee', action_tag: 'take_casual_walk', object_tag: 'coffee', metaphor_tag: 'coffee_joins_weekend', opener_tag: 'walk_nearby', sentence_shape: 'invitation_plus_small_pleasure' },
  { text: '出门时换条没走过的路，遇到小店就进去看看。', content_track: 'leisure_outing', semantic_core: 'wander_into_new_shop', action_tag: 'wander_nearby', object_tag: 'small_shop', metaphor_tag: 'feet_choose_route', opener_tag: 'let_feet_choose', sentence_shape: 'permission_plus_discovery' },
  { text: '找个地方坐一会儿吧，看看路人也挺有意思。', content_track: 'leisure_outing', semantic_core: 'watch_street_life_pass', action_tag: 'sit_and_watch', object_tag: 'street', metaphor_tag: 'street_life_as_stories', opener_tag: 'find_comfortable_seat', sentence_shape: 'invitation_plus_observation' },

  { text: '想到哪个熟人了，就发个消息聊两句。', content_track: 'social_connection', semantic_core: 'casual_message_has_value', action_tag: 'send_casual_hello', object_tag: 'familiar_person', metaphor_tag: 'none', opener_tag: 'message_someone_familiar', sentence_shape: 'invitation_plus_reframe' },
  { text: '有空约顿饭吧，吃什么可以见面再商量。', content_track: 'social_connection', semantic_core: 'unhurried_meal_together', action_tag: 'share_slow_meal', object_tag: 'shared_meal', metaphor_tag: 'conversation_growing', opener_tag: 'share_a_meal', sentence_shape: 'invitation_plus_image' },

  { text: '想看电影的话，挑部一直没顾上看的吧。', content_track: 'curiosity_play', semantic_core: 'travel_through_new_film', action_tag: 'watch_new_film', object_tag: 'film', metaphor_tag: 'story_as_travel', opener_tag: 'choose_new_film', sentence_shape: 'suggestion_plus_imagination' },
  { text: '有本书一直想看，就先翻几页，不赶着读完。', content_track: 'curiosity_play', semantic_core: 'browse_a_curious_book', action_tag: 'read_for_curiosity', object_tag: 'book', metaphor_tag: 'none', opener_tag: 'open_curious_book', sentence_shape: 'suggestion_plus_permission' },
  { text: '找点好玩的试试吧，没用处也没关系。', content_track: 'curiosity_play', semantic_core: 'explore_something_for_fun', action_tag: 'follow_curiosity', object_tag: 'playful_interest', metaphor_tag: 'none', opener_tag: 'today_suits_curiosity', sentence_shape: 'observation_plus_permission' },

  { text: '想喝点什么就给自己做一杯，按你喜欢的来。', content_track: 'home_ritual', semantic_core: 'make_favorite_drink_carefully', action_tag: 'make_favorite_drink', object_tag: 'drink', metaphor_tag: 'none', opener_tag: 'make_a_drink', sentence_shape: 'ritual_plus_reframe' },
  { text: '想听歌的话就放一首，挑你自己喜欢的。', content_track: 'home_ritual', semantic_core: 'change_room_mood_with_song', action_tag: 'play_a_song', object_tag: 'room', metaphor_tag: 'room_changes_expression', opener_tag: 'play_wanted_song', sentence_shape: 'small_ritual_plus_image' },
  { text: '有空做点喜欢吃的吧，简单一点也挺好。', content_track: 'home_ritual', semantic_core: 'cook_something_desired', action_tag: 'cook_for_pleasure', object_tag: 'kitchen', metaphor_tag: 'time_gains_aroma', opener_tag: 'make_something_tasty', sentence_shape: 'invitation_plus_personification' },

  { text: '今天吃点甜的怎么样？', content_track: 'small_delight', semantic_core: 'dessert_needs_no_occasion', action_tag: 'enjoy_small_treat', object_tag: 'dessert', metaphor_tag: 'none', opener_tag: 'dessert_permission', sentence_shape: 'reframe_plus_reason' },
  { text: '随便逛逛也挺好，非得买点啥吗。', content_track: 'small_delight', semantic_core: 'dress_for_casual_wandering', action_tag: 'wear_something_liked', object_tag: 'favorite_clothes', metaphor_tag: 'none', opener_tag: 'wear_something_liked', sentence_shape: 'small_choice_plus_example' },
  { text: '周末嘛，找个地方坐坐呗。', content_track: 'grounded_observation', semantic_core: 'window_drink_and_daydream', action_tag: 'daydream_by_window', object_tag: 'window', metaphor_tag: 'weekend_as_small_scene', opener_tag: 'leave_window_space', sentence_shape: 'scene_plus_weekend_image' },
  { text: '周末没安排？那就到时候再说呗。', content_track: 'grounded_observation', semantic_core: 'weekend_blank_is_free_living', action_tag: 'allow_open_time', object_tag: 'weekend_space', metaphor_tag: 'life_improvising', opener_tag: 'weekend_blank', sentence_shape: 'reframe_plus_personification' },
  { text: '零食这东西，还是自己爱吃的香。', content_track: 'object_humor', semantic_core: 'snack_and_drink_make_a_lineup', action_tag: 'enjoy_simple_setup', object_tag: 'drink_and_snack', metaphor_tag: 'snacks_as_lineup', opener_tag: 'if_snacks_ready', sentence_shape: 'conditional_plus_object_humor' }
];

/**
 * A broad, scene-safe reserve for slow or unavailable AI responses. These
 * lines deliberately rotate across work, daily life, friendship, delight and
 * restrained poetry so the fallback experience does not become a loop of
 * "slow down" reminders.
 */
const GENERAL_ZH: Template[] = [
  { text: '这件事先做个能用的版本，细节回头再改。', content_track: 'work_companion', semantic_core: 'workable_before_polished', action_tag: 'make_workable_version', object_tag: 'current_task', metaphor_tag: 'polish_as_second_pass', opener_tag: 'this_task_first', sentence_shape: 'work_reframe_plus_permission' },
  { text: '要是卡住了，试试先把已经知道的写下来。', content_track: 'work_companion', semantic_core: 'externalize_known_conditions', action_tag: 'write_known_conditions', object_tag: 'known_conditions', metaphor_tag: 'mind_carrying_answer', opener_tag: 'when_stuck', sentence_shape: 'micro_step_plus_reassurance' },
  { text: '工作上要是顾不过来，先把最重要的一件弄清楚。', content_track: 'work_companion', semantic_core: 'clarity_over_all_perfect', action_tag: 'clarify_priority', object_tag: 'important_item', metaphor_tag: 'tasks_as_scores', opener_tag: 'todays_work', sentence_shape: 'scope_reframe_plus_standard' },
  { text: '消息要是不着急回，就先把正在想的想完。', content_track: 'work_companion', semantic_core: 'protect_current_thought', action_tag: 'finish_current_thought', object_tag: 'email', metaphor_tag: 'thought_as_object_to_settle', opener_tag: 'email_can_wait', sentence_shape: 'boundary_plus_micro_focus' },
  { text: '待办有点多的话，先挑一件，后面的晚点看。', content_track: 'work_companion', semantic_core: 'tasks_arrive_one_at_a_time', action_tag: 'stay_with_current_item', object_tag: 'task_list', metaphor_tag: 'tasks_arriving_in_turn', opener_tag: 'however_long_the_list', sentence_shape: 'fact_reframe_plus_reassurance' },
  { text: '先做个能用的草稿吧，觉得不合适再改。', content_track: 'work_companion', semantic_core: 'usable_version_before_cleverness', action_tag: 'make_usable_version', object_tag: 'draft', metaphor_tag: 'cleverness_added_later', opener_tag: 'usable_version_first', sentence_shape: 'micro_step_plus_permission' },

  { text: '附近有没有哪条小路，你一直没走过？', content_track: 'leisure_outing', semantic_core: 'nearby_unwalked_route_as_destination', action_tag: 'take_new_nearby_route', object_tag: 'nearby_route', metaphor_tag: 'route_as_destination', opener_tag: 'if_scene_change_wanted', sentence_shape: 'conditional_plus_invitation' },
  { text: '下次买饮料，要不要换个没喝过的？', content_track: 'leisure_outing', semantic_core: 'small_surprise_on_next_outing', action_tag: 'try_new_drink', object_tag: 'new_drink', metaphor_tag: 'outing_contains_surprise', opener_tag: 'next_outing', sentence_shape: 'permission_plus_example' },
  { text: '出门时要是不赶时间，可以换条路走走。', content_track: 'leisure_outing', semantic_core: 'detour_refreshes_familiar_street', action_tag: 'take_small_detour', object_tag: 'street_corner', metaphor_tag: 'none', opener_tag: 'occasionally_detour', sentence_shape: 'small_action_plus_observation' },
  { text: '有空找个地方坐坐，看看附近有什么新鲜事。', content_track: 'leisure_outing', semantic_core: 'sit_and_watch_life_move', action_tag: 'sit_somewhere_comfortable', object_tag: 'surroundings', metaphor_tag: 'life_moving_itself', opener_tag: 'find_comfortable_place', sentence_shape: 'invitation_plus_observation' },

  { text: '遇到好玩的事，就发给你想分享的那个人。', content_track: 'social_connection', semantic_core: 'share_small_thing_without_importance', action_tag: 'share_small_thing', object_tag: 'familiar_person', metaphor_tag: 'none', opener_tag: 'share_with_someone', sentence_shape: 'invitation_plus_permission' },
  { text: '想起哪个朋友了，就找他随便聊上两句。', content_track: 'social_connection', semantic_core: 'casual_chat_needs_no_reason', action_tag: 'send_casual_message', object_tag: 'familiar_person', metaphor_tag: 'none', opener_tag: 'when_someone_comes_to_mind', sentence_shape: 'invitation_plus_reframe' },
  { text: '找天约顿饭吧，哪怕就近吃碗面也行。', content_track: 'social_connection', semantic_core: 'easy_meal_brings_conversation', action_tag: 'share_easy_meal', object_tag: 'dining_table', metaphor_tag: 'topics_arrive_at_table', opener_tag: 'when_time_allows', sentence_shape: 'invitation_plus_personification' },
  { text: '看到好笑的东西，找个熟人一起乐一乐吧。', content_track: 'social_connection', semantic_core: 'shared_laughter_extends_small_moment', action_tag: 'notice_shared_laughter', object_tag: 'small_moment', metaphor_tag: 'moment_lives_longer', opener_tag: 'small_thing_shared', sentence_shape: 'observation_plus_perspective' },

  { text: '看到不懂又有趣的东西，就顺手查一查。', content_track: 'curiosity_play', semantic_core: 'learn_useless_fun_fact', action_tag: 'follow_random_fact', object_tag: 'fun_fact', metaphor_tag: 'none', opener_tag: 'today_can', sentence_shape: 'permission_plus_play' },
  { text: '想看书的话，随便翻几页也行，不用定目标。', content_track: 'curiosity_play', semantic_core: 'browse_curious_book_without_finishing', action_tag: 'browse_book', object_tag: 'book', metaphor_tag: 'carry_idea_away', opener_tag: 'browse_some_pages', sentence_shape: 'invitation_plus_permission' },
  { text: '想看点别的，就挑部没看过的电影试试。', content_track: 'curiosity_play', semantic_core: 'switch_channel_through_new_film', action_tag: 'watch_new_film', object_tag: 'film', metaphor_tag: 'story_as_channel', opener_tag: 'choose_new_film', sentence_shape: 'invitation_plus_metaphor' },
  { text: '有什么一直好奇的，不如现在就查一查。', content_track: 'curiosity_play', semantic_core: 'follow_question_until_interesting', action_tag: 'explore_small_question', object_tag: 'ordinary_question', metaphor_tag: 'curiosity_takes_walk', opener_tag: 'follow_a_question', sentence_shape: 'playful_action_plus_personification' },

  { text: '想喝点新口味，就试着换种自己喜欢的饮料。', content_track: 'home_ritual', semantic_core: 'new_drink_changes_room_story', action_tag: 'make_different_drink', object_tag: 'favorite_cup', metaphor_tag: 'room_gains_story', opener_tag: 'change_cup_drink', sentence_shape: 'small_ritual_plus_image' },
  { text: '灯光要是不舒服，就调暗一点，怎么顺眼怎么来。', content_track: 'home_ritual', semantic_core: 'comfortable_light_changes_room_tone', action_tag: 'adjust_room_light', object_tag: 'room_light', metaphor_tag: 'room_changes_tone', opener_tag: 'adjust_the_light', sentence_shape: 'small_ritual_plus_personification' },
  { text: '想听什么歌？放一首呗。', content_track: 'home_ritual', semantic_core: 'song_resets_room_scene', action_tag: 'play_wanted_song', object_tag: 'room', metaphor_tag: 'room_as_stage', opener_tag: 'play_wanted_song', sentence_shape: 'small_ritual_plus_reframe' },
  { text: '自己做顿好吃的也挺划算，就是得洗碗。', content_track: 'home_ritual', semantic_core: 'cook_desired_food_to_mark_time', action_tag: 'cook_something_desired', object_tag: 'food', metaphor_tag: 'aroma_signs_time', opener_tag: 'make_something_desired', sentence_shape: 'ritual_plus_poetic_image' },

  { text: '欸，手边有水没？喝两口。', content_track: 'everyday_care', semantic_core: 'water_joins_the_day', action_tag: 'take_water', object_tag: 'water_cup', metaphor_tag: 'cup_participating', opener_tag: 'if_cup_nearby', sentence_shape: 'conditional_plus_light_action' },
  { text: '要是坐了有一会儿，就换个姿势，舒服点再说。', content_track: 'everyday_care', semantic_core: 'change_posture_for_variety', action_tag: 'change_posture', object_tag: 'chair', metaphor_tag: 'chair_scene_changes', opener_tag: 'while_sitting', sentence_shape: 'micro_action_plus_object_humor' },
  { text: '下一顿吃啥？这个值得琢磨一下。', content_track: 'everyday_care', semantic_core: 'choose_food_by_real_preference', action_tag: 'choose_desired_food', object_tag: 'next_meal', metaphor_tag: 'taste_has_a_vote', opener_tag: 'next_meal', sentence_shape: 'small_choice_plus_personification' },
  { text: '看屏幕看久了的话，先看看窗外，让眼睛歇会儿。', content_track: 'everyday_care', semantic_core: 'brief_view_beyond_screen', action_tag: 'look_away_briefly', object_tag: 'window', metaphor_tag: 'outside_without_loading', opener_tag: 'eyes_may_leave', sentence_shape: 'permission_plus_object_humor' },
  { text: '想换换状态的话，就去洗把脸，或者走几步。', content_track: 'everyday_care', semantic_core: 'small_reset_returns_to_day', action_tag: 'wash_or_walk', object_tag: 'small_routine', metaphor_tag: 'self_returning_to_day', opener_tag: 'wash_or_walk', sentence_shape: 'options_plus_reframe' },
  { text: '桌上要是有点乱，先收一小块就行，别大扫除。', content_track: 'everyday_care', semantic_core: 'clear_small_surface_space', action_tag: 'clear_small_space', object_tag: 'desk', metaphor_tag: 'desk_space_as_mental_margin', opener_tag: 'make_small_space', sentence_shape: 'micro_action_plus_parallel_reframe' },

  { text: '一会儿没想好也没关系，先做你现在想做的。', content_track: 'grounded_observation', semantic_core: 'moment_need_not_carry_whole_day', action_tag: 'keep_moment_in_scale', object_tag: 'current_moment', metaphor_tag: 'day_as_story', opener_tag: 'this_moment', sentence_shape: 'observation_plus_scale' },
  { text: '没什么特别的事也挺好，平平常常地过就行。', content_track: 'grounded_observation', semantic_core: 'ordinary_moment_is_complete', action_tag: 'notice_ordinary_moment', object_tag: 'ordinary_moment', metaphor_tag: 'none', opener_tag: 'ordinary_moment', sentence_shape: 'observation_plus_reframe' },
  { text: '偶尔看看周围吧，没准有点你没注意过的小事。', content_track: 'grounded_observation', semantic_core: 'notice_day_as_it_moves', action_tag: 'notice_surroundings', object_tag: 'day', metaphor_tag: 'day_as_path', opener_tag: 'day_moves_itself', sentence_shape: 'observation_plus_permission' },
  { text: '这会儿想不出做什么，随便看看也挺好。', content_track: 'grounded_observation', semantic_core: 'small_visible_things_form_moment', action_tag: 'notice_small_object', object_tag: 'visible_detail', metaphor_tag: 'moment_as_composition', opener_tag: 'small_visible_things', sentence_shape: 'observation_plus_personification' },

  { text: '眼下的事先慢慢来，后面怎么样，等会儿再看。', content_track: 'friendly_nudge', semantic_core: 'company_for_current_part_of_day', action_tag: 'stay_with_present', object_tag: 'rest_of_day', metaphor_tag: 'future_events_arriving', opener_tag: 'stay_with_you_here', sentence_shape: 'companionship_plus_boundary' },
  { text: '要是有点不顺，先别急着怪自己，看看再说。', content_track: 'friendly_nudge', semantic_core: 'rough_moment_needs_no_self_repair', action_tag: 'drop_self_repair', object_tag: 'current_moment', metaphor_tag: 'self_as_repair_project', opener_tag: 'if_moment_rough', sentence_shape: 'conditional_plus_reassurance' },
  { text: '有些事今天不想做，就留到你愿意的时候。', content_track: 'friendly_nudge', semantic_core: 'ordinary_self_is_reliable', action_tag: 'drop_competence_performance', object_tag: 'ordinary_self', metaphor_tag: 'competence_as_performance', opener_tag: 'today_need_not_perform', sentence_shape: 'permission_plus_reframe' },
  { text: '有些事本来就难，做得不顺不一定是你的问题。', content_track: 'friendly_nudge', semantic_core: 'difficulty_is_not_personal_failure', action_tag: 'separate_self_from_difficulty', object_tag: 'hard_thing', metaphor_tag: 'none', opener_tag: 'some_things_are_hard', sentence_shape: 'distinction_plus_reassurance' },
  { text: '认真对待就够了，别把每件事都当成自己的错。', content_track: 'friendly_nudge', semantic_core: 'care_without_carrying_everything', action_tag: 'carry_less_personally', object_tag: 'every_thing', metaphor_tag: 'things_carried_into_heart', opener_tag: 'you_can_care', sentence_shape: 'permission_plus_boundary' },
  { text: '这会儿想说什么就说什么，不用先想好道理。', content_track: 'friendly_nudge', semantic_core: 'brief_unpressured_companionship', action_tag: 'offer_company', object_tag: 'this_moment', metaphor_tag: 'standing_on_your_side', opener_tag: 'for_this_moment', sentence_shape: 'companionship_plus_plain_boundary' },

  { text: '喜欢的杯子要是在手边，拿来用就好。', content_track: 'small_delight', semantic_core: 'favorite_cup_changes_mood', action_tag: 'use_favorite_cup', object_tag: 'favorite_cup', metaphor_tag: 'cup_clocking_in', opener_tag: 'let_favorite_cup', sentence_shape: 'small_delight_plus_light_result' },
  { text: '想吃点零食就吃一点吧，挑你喜欢的就好。', content_track: 'small_delight', semantic_core: 'small_treat_needs_no_occasion', action_tag: 'allow_small_treat', object_tag: 'small_snack', metaphor_tag: 'snack_waiting_for_celebration', opener_tag: 'if_snack_nearby', sentence_shape: 'conditional_plus_permission' },
  { text: '背景看腻了的话，换张自己喜欢的试试。', content_track: 'small_delight', semantic_core: 'favorite_background_changes_day_expression', action_tag: 'change_background', object_tag: 'background', metaphor_tag: 'day_has_expression', opener_tag: 'change_a_background', sentence_shape: 'small_action_plus_playful_reframe' },
  { text: '手边东西歪了就顺手摆正，看着顺眼就行。', content_track: 'small_delight', semantic_core: 'align_one_small_object', action_tag: 'straighten_small_object', object_tag: 'small_object', metaphor_tag: 'world_cooperating', opener_tag: 'straighten_one_thing', sentence_shape: 'micro_action_plus_dry_humor' },
  { text: '偶尔找点好玩的看看，也不一定每次都得学点啥。', content_track: 'small_delight', semantic_core: 'mind_needs_harmless_wandering', action_tag: 'look_at_nonwork_thing', object_tag: 'nonwork_detail', metaphor_tag: 'mind_wandering', opener_tag: 'occasionally_look_elsewhere', sentence_shape: 'permission_plus_personification' },
  { text: '今天有什么想喝的，等有空就给自己买一杯。', content_track: 'small_delight', semantic_core: 'keep_one_small_anticipation', action_tag: 'name_small_pleasure', object_tag: 'favorite_drink', metaphor_tag: 'anticipation_as_reserved_space', opener_tag: 'today_can_keep', sentence_shape: 'permission_plus_example' },

  { text: '抬头看看远处吧，要是想发会儿呆，也行。', content_track: 'grounded_observation', semantic_core: 'untitled_time_beyond_screen', action_tag: 'look_farther', object_tag: 'untitled_time', metaphor_tag: 'time_without_title', opener_tag: 'look_a_little_farther', sentence_shape: 'micro_action_plus_poetic_image' },
  { text: '今天想换换花样，就去做件平时很少做的小事。', content_track: 'grounded_observation', semantic_core: 'day_need_not_be_straight_line', action_tag: 'visit_life_briefly', object_tag: 'day_path', metaphor_tag: 'day_as_path', opener_tag: 'today_need_not', sentence_shape: 'permission_plus_clear_metaphor' },
  { text: '空出来一会儿的话，就先别安排了，随便待着吧。', content_track: 'grounded_observation', semantic_core: 'unscheduled_space_allows_scenery', action_tag: 'leave_blank_space', object_tag: 'blank_space', metaphor_tag: 'scenery_entering_schedule', opener_tag: 'leave_some_blank', sentence_shape: 'micro_action_plus_poetic_observation' },
  { text: '做了一会儿想歇歇，就先放下，等会儿再说。', content_track: 'grounded_observation', semantic_core: 'pauses_belong_in_a_day', action_tag: 'allow_pause', object_tag: 'day', metaphor_tag: 'day_breathing_through_pauses', opener_tag: 'a_day_is_not_only', sentence_shape: 'reframe_plus_poetic_image' },
  { text: '要是有空，发会儿呆也挺好，不用找件事填着。', content_track: 'grounded_observation', semantic_core: 'time_not_all_given_to_tasks', action_tag: 'keep_idle_moment', object_tag: 'nearby_time', metaphor_tag: 'time_handed_to_tasks', opener_tag: 'time_at_hand', sentence_shape: 'boundary_plus_poetic_permission' },
  { text: '没做完也能先收起来，留张便签，明天好接着做。', content_track: 'grounded_observation', semantic_core: 'unfinished_can_rest_outside_period', action_tag: 'close_day_with_unfinished', object_tag: 'unfinished_work', metaphor_tag: 'unfinished_sleeping_outside_period', opener_tag: 'let_unfinished_rest', sentence_shape: 'poetic_image_plus_reassurance' }
];

const CONFIRMED_WORK_ZH: Record<ConfirmedWorkStatus, Template[]> = {
  workplace_arrival: [
    { text: '刚到公司，先坐稳，想好了再开始也来得及。', content_track: 'playful_boundary', semantic_core: 'mind_can_clock_in_after_arrival', action_tag: 'delay_mental_start', object_tag: 'mind', metaphor_tag: 'mind_clocking_in', opener_tag: 'person_arrived_at_workplace', sentence_shape: 'fact_plus_playful_permission' }
  ],
  working: [
    { text: '要是正在工作，就先照顾眼下这一件事。', content_track: 'grounded_observation', semantic_core: 'attention_need_not_stay_tense', action_tag: 'soften_attention', object_tag: 'attention', metaphor_tag: 'attention_as_tight_line', opener_tag: 'work_in_progress', sentence_shape: 'fact_plus_permission' }
  ],
  off_work: [
    { text: '下班了，今晚想吃点什么，选个自己喜欢的吧。', content_track: 'life_boundary', semantic_core: 'off_work_time_not_on_duty', action_tag: 'release_work_role', object_tag: 'remaining_time', metaphor_tag: 'time_on_duty', opener_tag: 'off_work_confirmed', sentence_shape: 'fact_plus_boundary' }
  ],
  overtime: [
    { text: '还在加班的话，先看看哪些能留到明天，别硬撑。', content_track: 'life_boundary', semantic_core: 'overtime_evening_keeps_personal_space', action_tag: 'keep_personal_space', object_tag: 'evening', metaphor_tag: 'evening_as_space', opener_tag: 'overtime_confirmed', sentence_shape: 'fact_plus_reallocation' }
  ]
};

const EMOTION_ZH: Record<string, Template> = {
  happy: { text: '心情不错啊，有没有什么小事想跟朋友分享？', content_track: 'grounded_observation', semantic_core: 'let_good_feeling_linger', action_tag: 'keep_feeling', object_tag: 'good_mood', metaphor_tag: 'mood_as_resource', opener_tag: 'good_feeling', sentence_shape: 'observation_plus_permission' },
  neutral: { text: '今天感觉平平也挺好，不用特意找点什么事。', content_track: 'permission_pause', semantic_core: 'ordinary_moment_is_enough', action_tag: 'allow_ordinary', object_tag: 'moment', metaphor_tag: 'none', opener_tag: 'nothing_special', sentence_shape: 'reframe_plus_permission' },
  angry: { text: '有点生气就先不急着回话，等你想好了再说。', content_track: 'grounded_observation', semantic_core: 'anger_needs_no_argument', action_tag: 'let_anger_rest', object_tag: 'anger', metaphor_tag: 'anger_as_fire', opener_tag: 'this_anger', sentence_shape: 'acknowledgment_plus_permission' },
  anxious: { text: '要是有点着急，先看眼下能做什么，一件就好。', content_track: 'grounded_observation', semantic_core: 'future_can_shrink_to_present', action_tag: 'narrow_to_present', object_tag: 'present_space', metaphor_tag: 'future_as_chase', opener_tag: 'no_need_to_chase', sentence_shape: 'permission_plus_grounding' },
  sad: { text: '难过的话先别勉强自己，有想聊的人就聊两句。', content_track: 'permission_pause', semantic_core: 'sadness_needs_no_performance', action_tag: 'allow_quiet', object_tag: 'moment', metaphor_tag: 'emotion_as_performance', opener_tag: 'this_moment', sentence_shape: 'permission_plus_acceptance' },
  exhausted: { text: '要是累了，就先找个地方歇会儿，别硬撑着。', content_track: 'permission_pause', semantic_core: 'exhaustion_needs_no_proof', action_tag: 'allow_stop', object_tag: 'current_moment', metaphor_tag: 'stopping_as_plan', opener_tag: 'no_more_proof', sentence_shape: 'permission_plus_reframe' }
};

function hydrate(template: Template, state: PipelineState): PerspectivePoolItem {
  return {
    ...template,
    metaphor_tag: 'none',
    opener_tag: describePerspective(template.text).opener,
    sentence_shape: describePerspective(template.text).expression,
    style: template.content_track || 'grounded_observation',
    track: template.content_track === 'sensory_reset' ? 'A_PHYSICAL' : 'D_THEME',
    dimension: template.semantic_core || 'local_fallback',
    state_fingerprint: state.stateFingerprint,
    environment_fingerprint: state.environmentFingerprint,
    prompt_version: STARTLY_PROMPT_VERSION,
    generated_at: Date.now()
  };
}

// Keep the authored voice; prefixes are not new conversations.
function hydrateVariants(template: Template, state: PipelineState): PerspectivePoolItem[] {
  return [hydrate(template, state)];
}

// These are conversational turns, not a list of wellness tasks. Each has a
// distinct meaning so rotation works even when Gemma is unavailable.
const CONVERSATION_ZH = {
  acknowledge: [
    '卡在一个地方的时候，真容易把自己也看扁了。',
    '越着急越绕的那种事，真挺烦的。',
    '哪有一看就全明白的，总得琢磨一会儿嘛。',
    '碰上难弄的，本来就没那么利索嘛。',
    '碰上拿不准的事，谁不来回琢磨啊。',
    '事情没个准话的时候，确实挺磨人。',
    '等一个结果，有时比做事情还费劲。',
    '没头绪的时候，确实越想越绕。',
  ],
  perspective: [
    '做得慢和做得差，也不是一回事。',
    '一次没弄好而已，也不能次次都算上吧。',
    '这事今天没答案，就先没答案呗。',
    '别人的一句话，有时候也就是随口一说。',
    '一件事再要紧，也没大到能代表你吧。',
    '聊不到一块儿，也可能就是各有各的想法。',
    '谁走之前就知道那是弯路啊。',
    '认真已经够费劲了，还得再嫌自己两句啊。',
  ],
  playful: [
    '事情怎么总觉得，自己最急。',
    '脑子偶尔绕个圈，还挺会挑时候。',
    '有些小事，排场倒是不小。',
    '计划这东西，跟现实好像不太熟。',
    '人又不是进度条，总不能卡一下就重装吧。',
    '有些答案，偏要等人不找它的时候才来。',
    '越想一次搞定，细节越爱凑热闹。',
    '一天过得快不快，跟星期几还真有点关系。',
  ],
  casual: [
    '这会儿，咱们不聊正事也行。',
    '偶尔什么也不说，也挺自在。',
    '讲真，有些事说出来就没那么大了。',
    '正事容易忘，离谱的小插曲倒记得挺牢。',
    '小时候觉得一天好长，现在倒反过来了。',
    '有些好笑的事，过几天想起来还想笑。',
    '普普通通的一天，也没什么不好。',
    '没什么大事，也可以是个挺好的消息。',
  ],
};

function conversationCandidates(state: PipelineState): PerspectivePoolItem[] {
  const mode = state.noveltyPlan.deliveryPlan.mode;
  if (mode === 'tiny_action') return [];
  const templates: Template[] = CONVERSATION_ZH[mode].map((text, index) => ({
    text, content_track: state.noveltyPlan.targetTrack,
    semantic_core: `conversation_${mode}_${index}`, action_tag: 'none', object_tag: 'none',
  }));
  const timeRemarks: Record<string, string> = {
    pre_lunch: '快到饭点了，午饭吃啥也算个正经问题。',
    midday_break: '饭点这会儿，别的话题也挺聊得开。',
    closing_window: '一天到这会儿，有些事没个结论也正常。',
    evening: '晚上了，今天也不止眼前这点事。',
    late_evening: '挺晚了，这会儿咱们就不聊什么大道理了。',
    late_night: '夜里想事情，有时候就是比白天绕。',
  };
  const timeRemark = timeRemarks[state.input.timeBlock];
  if (mode === 'acknowledge' && timeRemark) {
    templates.unshift({ text: timeRemark, content_track: state.noveltyPlan.targetTrack, semantic_core: `time_acknowledgment_${state.input.timeBlock}`, action_tag: 'none', object_tag: 'none' });
  }
  if (mode === 'acknowledge' && state.input.trigger === 'tab_return') {
    templates.unshift({ text: '回来啦，这儿不着急。', content_track: state.noveltyPlan.targetTrack, semantic_core: 'return_as_small_boundary', action_tag: 'none', object_tag: 'none' });
  }
  if (mode === 'acknowledge' && (state.input.tabSwitches10m || 0) >= 12) {
    templates.unshift({ text: '一会儿这页一会儿那页，思路确实容易断。', content_track: state.noveltyPlan.targetTrack, semantic_core: 'switching_can_interrupt_a_thought', action_tag: 'none', object_tag: 'none' });
  }
  if (mode === 'acknowledge' && ['heavy', 'overloaded'].includes(state.input.tabCountBucket)) {
    templates.unshift({ text: '开着这么多页，也不用每个都现在管。', content_track: state.noveltyPlan.targetTrack, semantic_core: 'open_pages_are_not_all_due_now', action_tag: 'none', object_tag: 'none' });
  }
  if (state.noveltyPlan.allowStateGuess && ['acknowledge', 'casual'].includes(mode)) {
    templates.unshift({ text: '是不是有点走神了？咱们聊点别的。', content_track: state.noveltyPlan.targetTrack, semantic_core: 'tentative_checkin_between_thoughts', action_tag: 'none', object_tag: 'none' });
  }
  return templates.map(template => hydrate(template, state));
}

function compactHash(value: string): number {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function leastRecentlyUsedFallback(
  candidates: PerspectivePoolItem[],
  state: PipelineState,
  history: PerspectiveHistory[]
): PerspectivePoolItem | undefined {
  if (candidates.length === 0) return undefined;
  const ranked = candidates.map((candidate, index) => {
    const semanticIndex = history.findIndex(item => (
      item.semanticCore === candidate.semantic_core || item.text === candidate.text
    ));
    return {
      candidate,
      index,
      recency: semanticIndex === -1 ? Number.POSITIVE_INFINITY : semanticIndex
    };
  });
  const oldest = Math.max(...ranked.map(item => item.recency));
  const tied = ranked.filter(item => item.recency === oldest);
  const seed = compactHash(`${state.stateFingerprint}|${history.length}`);
  return tied[seed % tied.length]?.candidate;
}

function selectFallbackCandidate(
  candidates: PerspectivePoolItem[],
  state: PipelineState,
  history: PerspectiveHistory[]
): PerspectivePoolItem | undefined {
  const selection = selectBestCandidate(candidates, state, history);
  if (selection.selected) return selection.selected;

  // When all fresh subjects are exhausted, relax only the broad topic rotation.
  // Exact sentences (30 days) and the same intention (7 days) stay blocked,
  // including the alternate phrasings of each intention.
  const hardSafeCandidates = candidates.filter(candidate => (
    validatePerspectiveCandidate(candidate, state, []).valid
    && memoryCooldownReasons(candidate.text, candidate.semantic_core, history).every(reason => reason === 'topic_cooldown')
  ));
  return leastRecentlyUsedFallback(hardSafeCandidates, state, history);
}

export function getStateAwareFallback(
  state: PipelineState,
  language: string,
  history: PerspectiveHistory[] = []
): PerspectivePoolItem | undefined {
  if (!language.toLowerCase().includes('chinese') && !language.toLowerCase().includes('zh')) return undefined;

  if (!state.input.clickedEmotion) {
    const conversational = selectFallbackCandidate(conversationCandidates(state), state, history);
    if (conversational) return conversational;
  }

  if (state.input.clickedEmotion) {
    const emotionCandidates = [
      EMOTION_ZH[state.input.clickedEmotion],
      ...GENERAL_ZH
    ].filter(Boolean).flatMap(template => hydrateVariants(template, state));
    return selectFallbackCandidate(emotionCandidates, state, history);
  }

  if (state.input.confirmedWorkStatus) {
    const confirmedCandidates = [
      ...CONFIRMED_WORK_ZH[state.input.confirmedWorkStatus],
      ...GENERAL_ZH
    ].flatMap(template => hydrateVariants(template, state));
    return selectFallbackCandidate(confirmedCandidates, state, history);
  }

  const isRestDay = state.input.dayKind === 'rest_day' || state.input.dayKind === 'public_holiday';
  const sceneSafeTemplates = isRestDay
    ? [...REST_DAY_ZH, ...GENERAL_ZH]
    : [...GENERAL_ZH, ...BASE_ZH[state.sceneResolution.baseScene]];
  const templates = [
    ...(OVERRIDE_ZH[state.sceneResolution.scene] || []),
    ...state.sceneResolution.modifiers.flatMap(modifier => MODIFIER_ZH[modifier] || []),
    ...sceneSafeTemplates
  ];
  if (state.noveltyPlan.allowStateGuess) {
    templates.unshift({ text: '是不是有点走神了？我也换个话题。', content_track: state.noveltyPlan.targetTrack, semantic_core: 'casual_mind_wandering_checkin', action_tag: 'none', object_tag: 'none' });
  }
  const candidates = templates.filter(Boolean).flatMap(template => hydrateVariants(template, state));
  return selectFallbackCandidate(candidates, state, history);
}
