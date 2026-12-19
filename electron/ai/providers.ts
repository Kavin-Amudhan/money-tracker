import type { AiProviderType, AiRuntimeConfig, AiTestResult } from '../../src/shared/types';
import type { RawParsedItem } from './prompt';

const REMOTE_TIMEOUT_MS = 12_000;
const OLLAMA_TIMEOUT_MS = 20_000;
const TEST_TIMEOUT_MS = 10_000;

export class AiProviderError extends Error {
  constructor(
    message: string,
    public readonly provider: AiProviderType,
    public readonly isTimeout = false
  ) {
    super(message);
    this.name = 'AiProviderError';
  }
}

export function validateProviderConfig(config: AiRuntimeConfig): string | null {
  switch (config.provider) {
    case 'offline':
      return null;
    case 'gemini':
      if (!config.geminiApiKey?.trim()) {
        return 'Gemini API key is missing.';
      }
      if (!config.geminiModel?.trim()) {
        return 'Gemini model is missing.';
      }
      return null;
    case 'openai_compat':
      if (!config.openAiBaseUrl?.trim()) {
        return 'OpenAI-compatible base URL is missing.';
      }
      if (!config.openAiApiKey?.trim()) {
        return 'OpenAI-compatible API key is missing.';
      }
      if (!config.openAiModel?.trim()) {
        return 'OpenAI-compatible model is missing.';
      }
      return null;
    case 'ollama':
      if (!config.ollamaBaseUrl?.trim()) {
        return 'Ollama base URL is missing.';
      }
      if (!config.ollamaModel?.trim()) {
        return 'Ollama model is missing.';
      }
      return null;
    default:
      return `Unsupported AI provider: ${String(config.provider)}`;
  }
}

function stripCodeFences(raw: string): string {
  const trimmed = raw.trim();
  const fencedMatch = trimmed.match(/^```(?:json|JSON)?\s*\r?\n?([\s\S]*?)\r?\n?```$/);
  if (fencedMatch && fencedMatch[1]) {
    return fencedMatch[1].trim();
  }
  return trimmed
    .replace(/^```(?:json|JSON)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
}

function findFirstBalancedJsonBlock(text: string): string | null {
  let startIdx = -1;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '{' || ch === '[') {
      startIdx = i;
      break;
    }
  }
  if (startIdx === -1) return null;

  const stack: string[] = [];
  let inString = false;
  let escaped = false;

  for (let i = startIdx; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
    } else if (ch === '{') {
      stack.push('}');
    } else if (ch === '[') {
      stack.push(']');
    } else if (ch === '}' || ch === ']') {
      const expected = stack.pop();
      if (ch !== expected) {
        return null;
      }
      if (stack.length === 0) {
        return text.slice(startIdx, i + 1);
      }
    }
  }

  return null;
}

export function extractJsonPayload(rawText: string): unknown {
  if (typeof rawText !== 'string' || !rawText.trim()) {
    throw new Error('Model returned empty response.');
  }

  const stripped = stripCodeFences(rawText);
  try {
    return JSON.parse(stripped);
  } catch {
    const block = findFirstBalancedJsonBlock(stripped) ?? findFirstBalancedJsonBlock(rawText);
    if (block) {
      return JSON.parse(block);
    }
    throw new Error('Could not parse valid JSON from model response.');
  }
}

function formatHttpErrorMessage(
  status: number,
  detail: string,
  provider: AiProviderType
): string {
  const suffix = detail ? `: ${detail}` : '';
  if (status === 401 || status === 403) {
    return `Authentication failed (HTTP ${status}) — check your API key${suffix}`;
  }
  if (status === 404) {
    return `Model or endpoint not found (HTTP 404) — verify model name and URL${suffix}`;
  }
  if (status === 429) {
    return `Rate limit exceeded (HTTP 429) — please retry shortly${suffix}`;
  }
  if (status === 400) {
    return `Invalid ${provider} request (HTTP 400) — check model name and API key${suffix}`;
  }
  return `HTTP ${status}${suffix}`;
}

function formatNetworkErrorMessage(
  err: unknown,
  provider: AiProviderType,
  config: AiRuntimeConfig
): string {
  const errObj = err as { message?: string; cause?: { code?: string; message?: string } };
  const msg = errObj?.message ?? String(err);
  const causeCode = errObj?.cause?.code ?? '';
  const combined = `${msg} ${causeCode}`.trim();

  if (/ECONNREFUSED/i.test(combined)) {
    if (provider === 'ollama') {
      return `Cannot reach Ollama at ${config.ollamaBaseUrl} (ECONNREFUSED). Is Ollama running?`;
    }
    return `Connection refused (ECONNREFUSED): ${msg}`;
  }

  return causeCode && !msg.includes(causeCode)
    ? `${msg} (${causeCode})`
    : msg || 'Network error';
}

async function fetchJsonWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number,
  config: AiRuntimeConfig
): Promise<unknown> {
  const provider = config.provider;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(url, {
      ...init,
      signal: controller.signal,
    });

    if (!response.ok) {
      let detail = '';
      try {
        const text = await response.text();
        detail = text.slice(0, 220).trim();
      } catch {
        detail = '';
      }
      throw new AiProviderError(
        formatHttpErrorMessage(response.status, detail, provider),
        provider
      );
    }

    return await response.json();
  } catch (err) {
    if (err instanceof AiProviderError) {
      throw err;
    }
    if (err instanceof Error && err.name === 'AbortError') {
      throw new AiProviderError(
        `Request timed out after ${Math.round(timeoutMs / 1000)}s.`,
        provider,
        true
      );
    }
    throw new AiProviderError(formatNetworkErrorMessage(err, provider, config), provider);
  } finally {
    clearTimeout(timer);
  }
}

export function extractGeminiResponseText(data: {
  candidates?: Array<{
    content?: {
      parts?: Array<{ text?: string; thought?: boolean }>;
    };
  }>;
}): string {
  const parts = data?.candidates?.[0]?.content?.parts ?? [];
  const nonThoughtParts = parts.filter(
    (p) => p && p.thought !== true && typeof p.text === 'string' && p.text.trim().length > 0
  );
  return nonThoughtParts
    .map((p) => p.text ?? '')
    .join('')
    .trim();
}

async function invokeProviderText(
  config: AiRuntimeConfig,
  systemPrompt: string,
  userPrompt: string,
  timeoutOverrideMs?: number
): Promise<string> {
  const configError = validateProviderConfig(config);
  if (configError) {
    throw new AiProviderError(configError, config.provider);
  }

  if (config.provider === 'gemini') {
    const model = config.geminiModel.trim();
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      model
    )}:generateContent?key=${encodeURIComponent(config.geminiApiKey.trim())}`;

    const generationConfig: Record<string, unknown> = {
      temperature: 0.1,
      responseMimeType: 'application/json',
    };
    if (/^gemini-2\.5-flash/i.test(model)) {
      generationConfig.thinkingConfig = { thinkingBudget: 0 };
    }

    const data = (await fetchJsonWithTimeout(
      url,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemPrompt }] },
          contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
          generationConfig,
        }),
      },
      timeoutOverrideMs ?? REMOTE_TIMEOUT_MS,
      config
    )) as {
      candidates?: Array<{
        content?: { parts?: Array<{ text?: string; thought?: boolean }> };
      }>;
    };

    const text = extractGeminiResponseText(data);
    if (!text) {
      throw new AiProviderError('Gemini returned no text content.', 'gemini');
    }
    return text;
  }

  if (config.provider === 'openai_compat') {
    const baseUrl = config.openAiBaseUrl.trim().replace(/\/$/, '');
    const url = `${baseUrl}/chat/completions`;

    const data = (await fetchJsonWithTimeout(
      url,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${config.openAiApiKey.trim()}`,
        },
        body: JSON.stringify({
          model: config.openAiModel.trim(),
          temperature: 0.1,
          response_format: { type: 'json_object' },
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt },
          ],
        }),
      },
      timeoutOverrideMs ?? REMOTE_TIMEOUT_MS,
      config
    )) as {
      choices?: Array<{
        message?: { content?: string | null };
      }>;
    };

    const text = data?.choices?.[0]?.message?.content?.trim() ?? '';
    if (!text) {
      throw new AiProviderError('OpenAI-compatible endpoint returned empty content.', 'openai_compat');
    }
    return text;
  }

  if (config.provider === 'ollama') {
    const baseUrl = config.ollamaBaseUrl.trim().replace(/\/$/, '');
    const url = `${baseUrl}/api/chat`;

    const data = (await fetchJsonWithTimeout(
      url,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: config.ollamaModel.trim(),
          stream: false,
          format: 'json',
          options: { temperature: 0.1 },
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt },
          ],
        }),
      },
      timeoutOverrideMs ?? OLLAMA_TIMEOUT_MS,
      config
    )) as {
      message?: { content?: string };
    };

    const text = data?.message?.content?.trim() ?? '';
    if (!text) {
      throw new AiProviderError('Ollama returned empty content.', 'ollama');
    }
    return text;
  }

  throw new AiProviderError(`Provider ${config.provider} does not support remote calls.`, config.provider);
}

export async function callAiProvider(
  config: AiRuntimeConfig,
  systemPrompt: string,
  userPrompt: string
): Promise<RawParsedItem[]> {
  const rawText = await invokeProviderText(config, systemPrompt, userPrompt);
  const parsed = extractJsonPayload(rawText);

  if (Array.isArray(parsed)) {
    return parsed as RawParsedItem[];
  }
  if (parsed && typeof parsed === 'object' && Array.isArray((parsed as { items?: unknown }).items)) {
    return (parsed as { items: RawParsedItem[] }).items;
  }
  throw new AiProviderError('Model JSON must contain an "items" array.', config.provider);
}

export async function testAiConnection(config: AiRuntimeConfig): Promise<AiTestResult> {
  if (config.provider === 'offline') {
    return {
      ok: true,
      provider: 'offline',
      latencyMs: 0,
      message: 'Offline deterministic parser ready.',
    };
  }

  const validationError = validateProviderConfig(config);
  if (validationError) {
    return {
      ok: false,
      provider: config.provider,
      latencyMs: 0,
      message: validationError,
    };
  }

  const startedAt = Date.now();
  try {
    const responseText = await invokeProviderText(
      config,
      'Return strict JSON only: {"ok":true}',
      'Ping',
      TEST_TIMEOUT_MS
    );
    extractJsonPayload(responseText);
    const latencyMs = Math.max(1, Date.now() - startedAt);
    const modelName =
      config.provider === 'gemini'
        ? config.geminiModel
        : config.provider === 'openai_compat'
          ? config.openAiModel
          : config.ollamaModel;

    return {
      ok: true,
      provider: config.provider,
      latencyMs,
      message: `Connected to ${modelName} (${latencyMs}ms).`,
    };
  } catch (err) {
    const latencyMs = Math.max(0, Date.now() - startedAt);
    const message = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      provider: config.provider,
      latencyMs,
      message: message || 'Connection test failed.',
    };
  }
}
