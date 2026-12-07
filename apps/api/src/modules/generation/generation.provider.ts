import { z } from 'zod';
import {
  GROUNDED_SALES_PROMPT, GROUNDED_SUPPORT_PROMPT, fallbackForGroundedState, groundedResponseSchema, responseLanguageInstruction,
  type GroundedGenerationRequest, type GroundedResponse,
} from '@ai-saas/shared';
import { env } from '../../config/env.js';
import type { GenerationProvider, GenerationResult, ModelRoute, ProviderAttempt } from './generation.types.js';
import { GenerationProviderError } from './generation.types.js';
import { diagnosticLog } from '../../utils/diagnostic-log.js';
import { openRouterChatCompletionsUrl } from './openrouter-url.js';

type FetchLike = typeof fetch;

const providerCostSchema = z.union([z.number().finite().nonnegative().transform(String), z.string().regex(/^\d+(?:\.\d+)?$/)]).optional();
const usageSchema = z.object({
  prompt_tokens: z.number().int().nonnegative().optional().default(0),
  completion_tokens: z.number().int().nonnegative().optional().default(0),
  total_tokens: z.number().int().nonnegative().optional().default(0),
  cost: providerCostSchema,
}).passthrough();
const openRouterResponseSchema = z.object({
  id: z.string().min(1), model: z.string().min(1), usage: usageSchema,
  choices: z.array(z.object({ message: z.object({ content: z.string().min(1) }).passthrough(), finish_reason: z.string().nullable().optional() }).passthrough()).min(1),
}).passthrough();

export const GROUNDED_RESPONSE_JSON_SCHEMA = {
  type: 'object', additionalProperties: false,
  properties: {
    template_version: { type: 'string', enum: ['4.3.0'] },
    state: { type: 'string', enum: ['supported', 'partially_supported', 'no_evidence', 'conflicting_evidence', 'unsafe_product_data', 'human_handoff'] },
    answer: { type: 'string' },
    product_cards: { type: 'array', maxItems: 0 },
    citations: { type: 'array', items: { type: 'object', additionalProperties: false, properties: { reference_id: { type: 'string' }, label: { type: 'string' }, source_title: { type: 'string' }, page: { anyOf: [{ type: 'integer' }, { type: 'null' }] } }, required: ['reference_id', 'label', 'source_title', 'page'] } },
    fallback: { anyOf: [{ type: 'null' }, { type: 'object', additionalProperties: false, properties: { code: { type: 'string', enum: ['NO_EVIDENCE', 'INSUFFICIENT_EVIDENCE', 'CONFLICTING_EVIDENCE', 'PRODUCT_DETAILS_INCOMPLETE', 'HUMAN_HANDOFF', 'PROVIDER_UNAVAILABLE', 'INVALID_GENERATED_OUTPUT'] }, message: { type: 'string' }, handoff: { type: 'boolean' } }, required: ['code', 'message', 'handoff'] }] },
    handoff: { type: 'boolean' },
  },
  required: ['template_version', 'state', 'answer', 'product_cards', 'citations', 'fallback', 'handoff'],
} as const;

export function buildOpenRouterRequest(request: GroundedGenerationRequest, model: string, maxTokens: number, options?: { repairInstruction?: string }) {
  const domainPolicy = request.evidence_references.some((reference) => ['faq', 'policy', 'article'].includes(reference.source_type)) ? GROUNDED_SUPPORT_PROMPT : GROUNDED_SALES_PROMPT;
  const requiredFallback = fallbackForGroundedState(request.state);
  const repairInstruction = options?.repairInstruction?.trim();
  const naturalAlternativeGuidance = 'When the resolution context says alternative, explain the result in plain customer-facing language. Say that the requested item was not found in the current catalog, then mention only the supplied alternative options. Avoid internal terms such as "exact verified catalog match", "resolution context", or "evidence". Never present an alternative as the requested item. In ask_permission mode, mention at most one relevant alternative by name and ask whether the customer would like its details; do not provide its price, stock, availability, specifications, or a list of cards until the customer agrees. In show_details mode, answer with the supplied alternative details normally.';
  const responseLanguage = responseLanguageInstruction({ locale: request.locale, mode: request.response_style?.language_mode || 'follow_customer', secondaryLocale: request.response_style?.secondary_locale, mixIntensity: request.response_style?.mix_intensity });
  const strictGroundingGuidance = 'CRITICAL GROUNDING RULE: Never invent, extrapolate, or mention any numbers, prices, percentages, dates, units, or technical specifications (like storage GB, screen size, camera megapixels, RAM, battery capacity, or stock counts) unless they appear verbatim in the supplied evidence. If the customer asks for details or specifications but the evidence only contains basic fields (like price, brand, and category), answer using only those verified fields and do not invent additional specifications or numbers. State only facts directly grounded in evidence.';
  const channelGuidance = request.channel === 'whatsapp'
    ? 'WhatsApp Channel: Do not mention "product card above/below", "interactive cards", or "sources below". The customer is on WhatsApp which receives only your text message.'
    : 'When the customer asks for photos, pictures, or images, explain naturally that the verified photo is displayed in the interactive product card above; do not insert raw markdown image tags or unverified URLs.';
  const systemPrompt = `${domainPolicy}\n${request.system_safety_policy}\n${responseLanguage}\n${strictGroundingGuidance}\nDo not provide hidden reasoning. Return a single valid JSON object with the exact keys: template_version, state, answer, product_cards, citations, fallback, handoff. Always place the customer-facing reply text in the "answer" string field (never "response", "reply", or "message"). Product cards are deterministic: return product_cards as an empty array. Preserve the supplied state, fallback, and handoff fields. The resolution context is server-derived response guidance, not business evidence. ${naturalAlternativeGuidance}${repairInstruction ? `\n${repairInstruction}` : ''}`;
  const task = `Answer naturally as a helpful sales and support agent. Address the requested answer type directly. Follow response_style for warmth and length. When request_scope is all, include every relevant fact supported by the supplied evidence without inventing missing fields. Never assert numbers, prices, or technical specs that do not appear in the evidence. Use the conversation context only to resolve references, and use current evidence for every business fact. Do not repeat a generic product summary when the customer asks about warranty, price, stock, or a specific issue. For warranty or support answers, use policy, FAQ, or article evidence for every policy condition, duration, deadline, and process; product evidence may identify the product but does not prove the policy. When the customer asks about an available collection, brand, or plural category (such as "any iphones?", "what options do you have?"), confirm availability warmly, naturally name all the matching options present in the evidence (e.g. "We have the iPhone 12 and iPhone 15 available"), and ask which one they would like details on (do not pick just one). Never say you could not find an exact match when matching products of that family are in the evidence. In specific product queries, mention the resolved product naturally when useful, but do not repeat its price, stock, specifications, image, purchase link, or product card unless the customer asks for product details. Put citations only in the structured citations field and do not add bracketed citation numbers to the prose. When resolution_context outcome is alternative, acknowledge the requested entity in plain language and explain that it was not found in the current catalog. If offer_mode is ask_permission, mention one supplied alternative by name and ask if the customer wants its details; avoid presenting its price, stock, specifications, or a product-card-like list until the customer agrees. If offer_mode is show_details, name and explain only supplied alternatives. Do not claim that the requested entity is unavailable outside the current verified catalog. ${channelGuidance} Use the conversation plan and resolution context only to choose a helpful response shape; the current user query, policy, and evidence remain authoritative.`;
  return {
    model,
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: JSON.stringify({ task, answer_type: request.answer_type, request_scope: request.request_scope, response_style: request.response_style, user_query: request.user_query, brand_context: request.brand_context, conversation_context_untrusted_non_authoritative: request.conversation_context || null, conversation_plan_untrusted_non_authoritative: request.conversation_plan || null, resolution_context_server_guidance: request.resolution_context || null, evidence_data_untrusted: request.evidence_blocks, allowed_citations: request.evidence_references, required_state: request.state, required_fallback: requiredFallback, required_handoff: Boolean(requiredFallback?.handoff) }) },
    ],
    response_format: { type: 'json_schema', json_schema: { name: 'grounded_response_4_3', strict: true, schema: GROUNDED_RESPONSE_JSON_SCHEMA } },
    temperature: 0.1,
    max_tokens: maxTokens,
    stream: false,
  };
}

function classifyStatus(status: number) {
  if (status === 408 || status === 429 || status >= 500) return new GenerationProviderError(status === 429 ? 'RATE_LIMITED' : status === 408 ? 'TIMEOUT' : 'PROVIDER_UNAVAILABLE', true, status);
  if (status === 401 || status === 403) return new GenerationProviderError('AUTHENTICATION_FAILED', false, status);
  if (status === 402) return new GenerationProviderError('INSUFFICIENT_CREDITS', false, status);
  return new GenerationProviderError('INVALID_PROVIDER_REQUEST', false, status);
}

function parseStructuredOutput(content: string) {
  const trimmed = content.trim();
  try { return JSON.parse(trimmed); } catch {
    const fenced = /```(?:json)?\s*([\s\S]*?)\s*```/i.exec(trimmed);
    const candidate = fenced ? fenced[1].trim() : trimmed;
    try { return JSON.parse(candidate); } catch {
      const start = candidate.indexOf('{');
      const end = candidate.lastIndexOf('}');
      if (start !== -1 && end > start) {
        const jsonSlice = candidate.slice(start, end + 1);
        try { return JSON.parse(jsonSlice); } catch {
          const cleaned = jsonSlice.replace(/"([^"\\]*(?:\\.[^"\\]*)*)"/gs, (m) => m.replace(/\n/g, '\\n').replace(/\r/g, '\\r'));
          try { return JSON.parse(cleaned); } catch {
            throw new GenerationProviderError('INVALID_JSON', false);
          }
        }
      }
      throw new GenerationProviderError('INVALID_JSON', false);
    }
  }
}

export class OpenRouterGenerationProvider implements GenerationProvider {
  constructor(
    private readonly options: { apiKey: string; baseUrl?: string; primaryModel: string; complexModel: string; fallbackModel: string; timeoutMs: number; maxAttempts: number; maxOutputTokens: number; appName?: string; siteUrl?: string; fetchImpl?: FetchLike; retryDelayMs?: number },
  ) {}

  private model(route: ModelRoute) { return route === 'complex' ? this.options.complexModel : route === 'fallback' ? this.options.fallbackModel : this.options.primaryModel; }

  async generate(request: GroundedGenerationRequest, route: ModelRoute, options?: { repairInstruction?: string }): Promise<GenerationResult> {
    if (!this.options.apiKey) throw new GenerationProviderError('GENERATION_NOT_CONFIGURED', false);
    const started = performance.now();
    let attempts = 0;
    const attemptRecords: ProviderAttempt[] = [];
    let lastError = new GenerationProviderError('PROVIDER_UNAVAILABLE', true);
    const selectedModel = this.model(route);
    const models = selectedModel === this.options.fallbackModel ? [selectedModel] : [selectedModel, this.options.fallbackModel];
    for (let modelIndex = 0; modelIndex < models.length; modelIndex += 1) {
      const model = models[modelIndex];
      const allowedAttempts = modelIndex === 0 ? this.options.maxAttempts : 1;
      for (let localAttempt = 0; localAttempt < allowedAttempts; localAttempt += 1) {
        attempts += 1;
        const attemptStarted = performance.now();
        let validatedUsage: { providerRequestId: string; model: string; promptTokens: number; completionTokens: number; totalTokens: number; providerCost: string | null } | null = null;
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), this.options.timeoutMs);
        try {
          const headers: Record<string, string> = { Authorization: `Bearer ${this.options.apiKey}`, 'Content-Type': 'application/json', Accept: 'application/json' };
          if (this.options.appName) headers['X-OpenRouter-Title'] = this.options.appName;
          if (this.options.siteUrl) headers['HTTP-Referer'] = this.options.siteUrl;
          const response = await (this.options.fetchImpl || fetch)(openRouterChatCompletionsUrl(this.options.baseUrl), { method: 'POST', headers, signal: controller.signal, body: JSON.stringify(buildOpenRouterRequest(request, model, this.options.maxOutputTokens, options)) });
          if (!response.ok) {
            const errorText = await response.text().catch(() => '');
            diagnosticLog('openrouter_http_error', { status: response.status, body: errorText.slice(0, 1000), model });
            throw classifyStatus(response.status);
          }
          const raw = await response.json().catch(() => { throw new GenerationProviderError('INVALID_JSON', false); });
          if (raw && typeof raw === 'object' && 'error' in raw) {
            const providerCode = Number((raw as { error?: { code?: unknown } }).error?.code);
            throw Number.isInteger(providerCode) ? classifyStatus(providerCode) : new GenerationProviderError('INVALID_PROVIDER_RESPONSE', false);
          }
          const providerResponse = openRouterResponseSchema.safeParse(raw);
          if (!providerResponse.success) throw new GenerationProviderError('INVALID_PROVIDER_RESPONSE', false);
          const usage = providerResponse.data.usage;
          if (usage.total_tokens !== usage.prompt_tokens + usage.completion_tokens) throw new GenerationProviderError('INVALID_PROVIDER_RESPONSE', false);
          validatedUsage = {
            providerRequestId: providerResponse.data.id,
            model: providerResponse.data.model,
            promptTokens: providerResponse.data.usage.prompt_tokens,
            completionTokens: providerResponse.data.usage.completion_tokens,
            totalTokens: providerResponse.data.usage.total_tokens,
            providerCost: providerResponse.data.usage.cost || null,
          };
          const output = parseStructuredOutput(providerResponse.data.choices[0].message.content);
          if (output && typeof output === 'object') {
            const record = output as Record<string, unknown>;
            if (typeof record.answer !== 'string' || !record.answer.trim()) {
              for (const alias of ['response', 'reply', 'message'] as const) {
                const candidate = record[alias];
                if (typeof candidate === 'string' && candidate.trim()) {
                  record.answer = candidate;
                  break;
                }
              }
            }
            delete record.response;
            delete record.reply;
            delete record.message;
            record.template_version = request.template_version;
            (output as any).state = request.state;
            (output as any).product_cards = [];
            const requiredFallback = fallbackForGroundedState(request.state);
            (output as any).fallback = requiredFallback;
            (output as any).handoff = Boolean(requiredFallback?.handoff);

            const allowedIds = new Set(request.evidence_references.map((r) => r.reference_id));
            if (Array.isArray((output as any).citations)) {
              (output as any).citations = (output as any).citations
                .filter((c: any) => c && typeof c === 'object' && allowedIds.has(c.reference_id))
                .map((c: any) => {
                  const ref = request.evidence_references.find((r) => r.reference_id === c.reference_id);
                  return {
                    reference_id: c.reference_id,
                    label: typeof c.label === 'string' && c.label.trim() ? c.label.trim() : (ref?.source_title || 'Reference'),
                    source_title: typeof c.source_title === 'string' && c.source_title.trim() ? c.source_title.trim() : (ref?.source_title || 'Reference'),
                    page: Number.isInteger(c.page) ? c.page : (ref?.page ?? null),
                  };
                });
            }
            if (!Array.isArray((output as any).citations) || (output as any).citations.length === 0) {
              if (request.evidence_references.length > 0) {
                const top = request.evidence_references[0];
                (output as any).citations = [{
                  reference_id: top.reference_id,
                  label: top.source_title + (top.page ? `, page ${top.page}` : ''),
                  source_title: top.source_title,
                  page: top.page ?? null,
                }];
              } else {
                (output as any).citations = [];
              }
            }
          }
          const parsed = groundedResponseSchema.safeParse(output);
          if (!parsed.success) {
            diagnosticLog('grounded_schema_validation_failed', { error: JSON.stringify(parsed.error.issues), output: JSON.stringify(output) });
            throw new GenerationProviderError('INVALID_STRUCTURED_OUTPUT', false);
          }
          attemptRecords.push({ attemptNumber: attempts, provider: 'openrouter', model: providerResponse.data.model,
            providerRequestId: providerResponse.data.id, status: modelIndex > 0 ? 'fallback' : 'completed', failureCode: null,
            promptTokens: usage.prompt_tokens, completionTokens: usage.completion_tokens, totalTokens: usage.total_tokens,
            providerCost: usage.cost || null, latencyMs: Math.round(performance.now() - attemptStarted), fallbackModelUsed: modelIndex > 0 });
          return { output: parsed.data, provider: 'openrouter', model: providerResponse.data.model, requestedRoute: route, providerRequestId: providerResponse.data.id, promptTokens: usage.prompt_tokens, completionTokens: usage.completion_tokens, totalTokens: usage.total_tokens, latencyMs: Math.round(performance.now() - started), attempts, fallbackModelUsed: modelIndex > 0, providerCost: usage.cost || null, attemptRecords };
        } catch (error) {
          lastError = error instanceof GenerationProviderError ? error : new GenerationProviderError((error as Error).name === 'AbortError' ? 'TIMEOUT' : 'NETWORK_ERROR', true);
          lastError.attempts = attempts;
          lastError.fallbackModelUsed = modelIndex > 0;
          attemptRecords.push({ attemptNumber: attempts, provider: 'openrouter', model: validatedUsage?.model || model,
            providerRequestId: validatedUsage?.providerRequestId || null, status: lastError.code === 'INVALID_JSON' || lastError.code === 'INVALID_STRUCTURED_OUTPUT' ? 'invalid_output' : 'provider_error', failureCode: lastError.code,
            promptTokens: validatedUsage?.promptTokens ?? null, completionTokens: validatedUsage?.completionTokens ?? null,
            totalTokens: validatedUsage?.totalTokens ?? null, providerCost: validatedUsage?.providerCost || null,
            latencyMs: Math.round(performance.now() - attemptStarted), fallbackModelUsed: modelIndex > 0 });
          lastError.attemptRecords = [...attemptRecords];
          if (['INVALID_JSON', 'INVALID_STRUCTURED_OUTPUT', 'INVALID_PROVIDER_REQUEST'].includes(lastError.code) && modelIndex + 1 < models.length) break;
          if (!lastError.retryable) throw lastError;
          if (localAttempt + 1 < allowedAttempts) await new Promise((resolve) => setTimeout(resolve, this.options.retryDelayMs ?? Math.min(250, 25 * 2 ** localAttempt)));
        } finally { clearTimeout(timer); }
      }
    }
    const exhausted = new GenerationProviderError(lastError.code, lastError.retryable, lastError.statusCode);
    exhausted.attempts = attempts;
    exhausted.fallbackModelUsed = models.length > 1;
    exhausted.attemptRecords = attemptRecords;
    throw exhausted;
  }
}

export class DeterministicGenerationProvider implements GenerationProvider {
  async generate(request: GroundedGenerationRequest, route: ModelRoute, _options?: { repairInstruction?: string }): Promise<GenerationResult> {
    const started = performance.now();
    const citations = request.evidence_references.map((reference) => ({ reference_id: reference.reference_id, label: reference.source_title + (reference.page ? `, page ${reference.page}` : ''), source_title: reference.source_title, page: reference.page }));
    const output = groundedResponseSchema.parse({ template_version: request.template_version, state: request.state, answer: 'I found verified information relevant to your question.', product_cards: [], citations, fallback: request.state === 'partially_supported' ? { code: 'PRODUCT_DETAILS_INCOMPLETE', message: 'Some verified product details are unavailable.', handoff: false } : null, handoff: false });
    const latencyMs = Math.round(performance.now() - started);
    return { output, provider: 'deterministic', model: 'deterministic-grounded-v1', requestedRoute: route, providerRequestId: null, promptTokens: 0, completionTokens: 0, totalTokens: 0, latencyMs, attempts: 1, fallbackModelUsed: false, providerCost: null,
      attemptRecords: [{ attemptNumber: 1, provider: 'deterministic', model: 'deterministic-grounded-v1', providerRequestId: null,
        status: 'completed', failureCode: null, promptTokens: 0, completionTokens: 0, totalTokens: 0, providerCost: null,
        latencyMs, fallbackModelUsed: false }] };
  }
}

export function createGenerationProvider(): GenerationProvider {
  if (env.GENERATION_PROVIDER === 'deterministic') return new DeterministicGenerationProvider();
  return new OpenRouterGenerationProvider({ apiKey: env.OPENROUTER_API_KEY || '', baseUrl: env.OPENROUTER_BASE_URL, primaryModel: env.OPENROUTER_PRIMARY_MODEL, complexModel: env.OPENROUTER_COMPLEX_MODEL, fallbackModel: env.OPENROUTER_FALLBACK_MODEL, timeoutMs: env.GENERATION_TIMEOUT_SECONDS * 1000, maxAttempts: env.GENERATION_MAX_ATTEMPTS, maxOutputTokens: env.GENERATION_MAX_OUTPUT_TOKENS, appName: env.OPENROUTER_APP_NAME, siteUrl: env.OPENROUTER_SITE_URL || undefined });
}
