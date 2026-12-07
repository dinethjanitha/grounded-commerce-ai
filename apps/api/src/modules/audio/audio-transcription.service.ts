import { env } from '../../config/env.js';
import { openRouterChatCompletionsUrl } from '../generation/openrouter-url.js';

export interface AudioTranscriptionResult {
  transcript: string | null;
  language: 'si' | 'si-Latn' | 'ta' | 'ta-Latn' | 'en';
  confidence: number;
  durationSeconds?: number;
}

export class AudioTranscriptionService {
  private static readonly MAX_AUDIO_BYTES = 2 * 1024 * 1024; // 2 MB ceiling

  static async transcribe(
    audioBuffer: Buffer,
    mimeType = 'audio/ogg'
  ): Promise<AudioTranscriptionResult> {
    if (!audioBuffer || audioBuffer.length === 0) {
      return { transcript: null, language: 'en', confidence: 0 };
    }

    if (audioBuffer.length > this.MAX_AUDIO_BYTES) {
      throw new Error(`AUDIO_TOO_LARGE: Voice note exceeded ${this.MAX_AUDIO_BYTES} bytes limit`);
    }

    const apiKey = env.OPENROUTER_API_KEY;
    if (!apiKey) {
      throw new Error('OPENROUTER_API_KEY is not configured');
    }

    const model = env.OPENROUTER_PRIMARY_MODEL || 'google/gemini-2.5-flash';
    const base64Audio = audioBuffer.toString('base64');
    const audioDataUri = `data:${mimeType};base64,${base64Audio}`;

    const systemPrompt = `You are an expert audio transcription system specializing in Sri Lankan and South Asian speech and multilingual code-switching.
Accurately transcribe the spoken audio:
1. If the user speaks Sinhala, transcribe accurately in natural Sinhala script (or in natural Singlish if they are code-switching with English words).
2. If the user speaks Tamil, transcribe in Tamil script or Tanglish.
3. If English, transcribe in English.
4. Do NOT translate or rephrase. Transcribe verbatim what the user said.
5. If the audio is completely silent or indecipherable noise, set transcript to null.
6. Format your output strictly as a single JSON object with no markdown fences:
{
  "transcript": string | null,
  "language": "si" | "si-Latn" | "ta" | "ta-Latn" | "en",
  "confidence": number
}`;

    const payload = {
      model,
      messages: [
        { role: 'system', content: systemPrompt },
        {
          role: 'user',
          content: [
            { type: 'text', text: 'Transcribe this WhatsApp audio message accurately.' },
            {
              type: 'image_url', // OpenRouter supports audio data URIs via the multimodal content block
              image_url: { url: audioDataUri },
            },
          ],
        },
      ],
      temperature: 0.1,
      max_tokens: 500,
    };

    const response = await fetch(openRouterChatCompletionsUrl(), {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        'HTTP-Referer': env.OPENROUTER_SITE_URL || 'https://triplewlabs.com',
        'X-Title': env.OPENROUTER_APP_NAME || 'Triple W Labs AI SaaS',
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(20_000),
    });

    if (!response.ok) {
      throw new Error(`TRANSCRIPTION_PROVIDER_FAILED: ${response.status}`);
    }

    const data = (await response.json()) as any;
    const content = data?.choices?.[0]?.message?.content?.trim() || '{}';

    try {
      const cleanJson = content.replace(/^```(?:json)?/i, '').replace(/```$/i, '').trim();
      const parsed = JSON.parse(cleanJson);
      return {
        transcript: typeof parsed.transcript === 'string' && parsed.transcript.trim() ? parsed.transcript.trim() : null,
        language: ['si', 'si-Latn', 'ta', 'ta-Latn', 'en'].includes(parsed.language) ? parsed.language : 'en',
        confidence: typeof parsed.confidence === 'number' ? Math.max(0, Math.min(1, parsed.confidence)) : 0.9,
      };
    } catch {
      // Fallback: if model returned plain text instead of JSON
      if (content && !content.startsWith('{')) {
        return {
          transcript: content.slice(0, 1000),
          language: 'en',
          confidence: 0.8,
        };
      }
      return { transcript: null, language: 'en', confidence: 0 };
    }
  }
}
