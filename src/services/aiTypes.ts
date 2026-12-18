export type AiMessage = {
  role: 'system' | 'user' | 'assistant';
  content: string;
};

export type AiCompletionPayload = {
  messages: AiMessage[];
  temperature?: number;
  max_tokens?: number;
  stream?: boolean;
  response_format?: { type: 'json_object' };
  repair_feedback?: Array<{ text: string; reasons: string[] }>;
  purpose?: 'perspective' | 'deep_care' | 'private_chat';
};
