import { env } from '../../config/env.js';

/** Resolve the chat-completions endpoint from an OpenAI-compatible base URL. */
export function openRouterChatCompletionsUrl(baseUrl: string = env.OPENROUTER_BASE_URL): string {
  const normalized = baseUrl.trim().replace(/\/+$/, '');
  return normalized.endsWith('/chat/completions') ? normalized : `${normalized}/chat/completions`;
}
