// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import { AppSettings, AIConnectionStatus } from '../types/meeting';

export interface AIModelOption {
  id: string;
  name: string;
  tag?: string;
  contextWindow?: string;
}

export interface AIProviderConfig {
  id: string;
  name: string;
  category: 'cloud' | 'local' | 'custom';
  description: string;
  defaultEndpoint?: string;
  keyPlaceholder?: string;
  requiresKey: boolean;
  supportsCustomEndpoint?: boolean;
  supportsFetchModels?: boolean;
  models: AIModelOption[];
}

export interface AIAgentDef {
  id: string;
  name: string;
  role: string;
  description: string;
  recommendedModelTag?: string;
}

export interface ResolvedAIModel {
  agentId: string;
  providerId: string;
  providerName: string;
  modelId: string;
  modelName?: string;
  apiKey?: string;
  baseUrl?: string;
  status: AIConnectionStatus;
  statusMessage?: string;
  isOverride: boolean;
  isUsable: boolean;
  error?: string;
}

export const AI_PROVIDERS_CONFIG: AIProviderConfig[] = [
  {
    id: 'builtin-ai',
    name: 'Built-in Neural AI (Local)',
    category: 'local',
    description: '100% private, on-device AI running quantized GGUF neural models directly on your hardware. Zero cloud latency or telemetry.',
    requiresKey: false,
    models: [
      { id: 'qwen3.5:4b', name: 'Qwen 3.5 4B (High Quality)', tag: 'Recommended (On-Device)', contextWindow: '32k' },
      { id: 'qwen3.5:2b', name: 'Qwen 3.5 2B (Balanced)', tag: 'Fast (On-Device)', contextWindow: '32k' },
      { id: 'gemma3:4b', name: 'Gemma 3 4B (Balanced)', tag: 'On-Device', contextWindow: '32k' },
      { id: 'gemma3:1b', name: 'Gemma 3 1B (Fast)', tag: 'Lightweight', contextWindow: '32k' }
    ]
  },
  {
    id: 'ollama',
    name: 'Ollama (Local)',
    category: 'local',
    description: 'Connect to private self-hosted models running locally on your machine or private LAN.',
    defaultEndpoint: 'http://127.0.0.1:11434',
    requiresKey: false,
    supportsCustomEndpoint: true,
    supportsFetchModels: true,
    models: [
      { id: 'qwen3.5:4b', name: 'Qwen 3.5 4B', tag: 'Local Qwen', contextWindow: '32k' },
      { id: 'llama3.2:3b', name: 'Llama 3.2 3B', tag: 'Meta Local', contextWindow: '128k' },
      { id: 'mistral:7b', name: 'Mistral 7B', tag: 'European AI', contextWindow: '32k' },
      { id: 'deepseek-r1:8b', name: 'DeepSeek R1 8B', tag: 'Local Reasoning', contextWindow: '64k' }
    ]
  },
  {
    id: 'openai',
    name: 'OpenAI',
    category: 'cloud',
    description: 'Industry-standard reasoning and intelligence with GPT-4o, GPT-4o-mini, and o1/o3 reasoning models.',
    keyPlaceholder: 'sk-proj-...',
    requiresKey: true,
    supportsFetchModels: true,
    models: [
      { id: 'gpt-4o', name: 'GPT-4o (Omni)', tag: 'Recommended', contextWindow: '128k' },
      { id: 'gpt-4o-mini', name: 'GPT-4o Mini', tag: 'Fast & Cost-Efficient', contextWindow: '128k' },
      { id: 'o1', name: 'o1 Reasoning', tag: 'Deep Thinking', contextWindow: '200k' },
      { id: 'o3-mini', name: 'o3-mini', tag: 'Fast Reasoning', contextWindow: '200k' },
      { id: 'gpt-4-turbo', name: 'GPT-4 Turbo', tag: 'Production', contextWindow: '128k' }
    ]
  },
  {
    id: 'anthropic',
    name: 'Anthropic Claude',
    category: 'cloud',
    description: 'Nuanced synthesis, deep reasoning, and executive note drafting with Claude 3.7 & 3.5 Sonnet.',
    keyPlaceholder: 'sk-ant-...',
    requiresKey: true,
    supportsFetchModels: true,
    models: [
      { id: 'claude-3-7-sonnet-latest', name: 'Claude 3.7 Sonnet', tag: 'Hybrid Thinking', contextWindow: '200k' },
      { id: 'claude-3-5-sonnet-20241022', name: 'Claude 3.5 Sonnet', tag: 'Recommended', contextWindow: '200k' },
      { id: 'claude-3-5-haiku-20241022', name: 'Claude 3.5 Haiku', tag: 'Fast Synthesis', contextWindow: '200k' },
      { id: 'claude-3-opus-20240229', name: 'Claude 3 Opus', tag: 'Complex Nuance', contextWindow: '200k' }
    ]
  },
  {
    id: 'google',
    name: 'Google Gemini',
    category: 'cloud',
    description: 'Ultra long-context multi-modal reasoning with Gemini 2.5 and 1.5 architectures.',
    keyPlaceholder: 'AIzaSy...',
    requiresKey: true,
    supportsFetchModels: true,
    models: [
      { id: 'gemini-2.5-flash', name: 'Gemini 2.5 Flash', tag: 'Recommended', contextWindow: '1M' },
      { id: 'gemini-2.5-pro', name: 'Gemini 2.5 Pro', tag: 'Deep Analysis', contextWindow: '2M' },
      { id: 'gemini-2.0-flash', name: 'Gemini 2.0 Flash', tag: 'Fast Multimodal', contextWindow: '1M' },
      { id: 'gemini-1.5-pro', name: 'Gemini 1.5 Pro', tag: '2M Context', contextWindow: '2M' },
      { id: 'gemini-1.5-flash', name: 'Gemini 1.5 Flash', tag: 'High Speed', contextWindow: '1M' }
    ]
  },
  {
    id: 'groq',
    name: 'Groq',
    category: 'cloud',
    description: 'Ultra high-speed LPU inference engine powering open weight models with sub-second latency.',
    keyPlaceholder: 'gsk_...',
    requiresKey: true,
    supportsFetchModels: true,
    models: [
      { id: 'llama-3.3-70b-versatile', name: 'Llama 3.3 70B Versatile', tag: 'Recommended', contextWindow: '128k' },
      { id: 'llama-3.1-8b-instant', name: 'Llama 3.1 8B Instant', tag: 'Sub-Second', contextWindow: '128k' },
      { id: 'mixtral-8x7b-32768', name: 'Mixtral 8x7B 32k', tag: 'MoE Inference', contextWindow: '32k' },
      { id: 'deepseek-r1-distill-llama-70b', name: 'DeepSeek R1 Distill 70B', tag: 'Fast Reasoning', contextWindow: '128k' }
    ]
  },
  {
    id: 'openrouter',
    name: 'OpenRouter',
    category: 'cloud',
    description: 'Unified API routing across 200+ models with automatic failover, load balancing, and competitive rates.',
    keyPlaceholder: 'sk-or-v1-...',
    requiresKey: true,
    supportsFetchModels: true,
    models: [
      { id: 'meta-llama/llama-3.3-70b-instruct', name: 'Meta Llama 3.3 70B Instruct', tag: 'Recommended', contextWindow: '128k' },
      { id: 'anthropic/claude-3.5-sonnet', name: 'Claude 3.5 Sonnet', tag: 'Top Quality', contextWindow: '200k' },
      { id: 'openai/gpt-4o', name: 'OpenAI GPT-4o', tag: 'Omni Reasoning', contextWindow: '128k' },
      { id: 'deepseek/deepseek-r1', name: 'DeepSeek R1', tag: 'Full Reasoning', contextWindow: '128k' }
    ]
  },
  {
    id: 'custom',
    name: 'Custom OpenAI-Compatible Server',
    category: 'custom',
    description: 'Connect to any OpenAI-compatible API endpoint (vLLM, LM Studio, Together AI, DeepSeek, LocalAI).',
    defaultEndpoint: 'http://localhost:8000/v1',
    keyPlaceholder: 'Optional API Key (if required)',
    requiresKey: false,
    supportsCustomEndpoint: true,
    supportsFetchModels: true,
    models: [
      { id: 'custom-model', name: 'Custom Model (Auto-detect)', tag: 'Server Model', contextWindow: 'Configurable' }
    ]
  }
];

export const AI_AGENTS_CONFIG: AIAgentDef[] = [
  {
    id: 'mom_synthesis',
    name: 'MOM Synthesis Agent',
    role: 'Executive Summary & Minutes',
    description: 'Synthesizes meeting dialogue into structured executive summaries, decisions, and highlights.',
    recommendedModelTag: 'Requires High Coherence'
  },
  {
    id: 'action_items',
    name: 'Action Items Agent',
    role: 'Task Extraction & Ownership',
    description: 'Extracts action items, assignees, deadlines, and deliverables with high precision.',
    recommendedModelTag: 'Requires Structured Output'
  },
  {
    id: 'ask_ai',
    name: 'Ask AI Assistant',
    role: 'Meeting Q&A & Analysis',
    description: 'Interactively answers questions, searches topics, and analyzes context from recorded transcripts.',
    recommendedModelTag: 'Requires Fast Latency'
  }
];

export function isNonChatOrTranscriptionModel(modelId: string): boolean {
  const lower = modelId.toLowerCase();
  if (
    lower.includes('whisper') ||
    lower.includes('audio') ||
    lower.includes('tts') ||
    lower.includes('stt') ||
    lower.includes('speech') ||
    lower.includes('parakeet')
  ) {
    return true;
  }
  if (
    lower.includes('embed') ||
    lower.includes('similarity') ||
    lower.includes('bge-') ||
    lower.includes('e5-') ||
    lower.includes('instructor')
  ) {
    return true;
  }
  if (lower.includes('moderat') || lower.includes('guard')) {
    return true;
  }
  if (
    lower.includes('dall-e') ||
    lower.includes('imagen') ||
    lower.includes('midjourney') ||
    lower.includes('stable-diffusion') ||
    lower.includes('flux')
  ) {
    return true;
  }
  if (
    lower.includes('babbage') ||
    lower.includes('davinci') ||
    lower.includes('curie') ||
    lower.includes('ada')
  ) {
    return true;
  }
  return false;
}

export function getAvailableModelsForProvider(
  settings: AppSettings | null | undefined,
  providerId: string
): AIModelOption[] {
  const provDef = AI_PROVIDERS_CONFIG.find(p => p.id === providerId);
  const baseModels = provDef ? [...provDef.models] : [];
  const cred = settings?.aiProviders?.[providerId];
  const apiKey = (cred?.apiKey || '').trim();
  const fetched = cred?.fetchedModels || [];

  // For built-in AI (local weights), always return baseModels
  if (providerId === 'builtin-ai' || providerId === 'builtin') {
    return baseModels;
  }

  // Providers requiring an API key: if NO API key is inserted, show NO models
  if (provDef?.requiresKey && !apiKey) {
    return [];
  }

  // After fetching LLM models, ONLY show the models present in the fetched API list
  if (fetched && fetched.length > 0) {
    const baseModelMap = new Map<string, AIModelOption>();
    for (const m of baseModels) {
      baseModelMap.set(m.id.toLowerCase(), m);
    }

    const result: AIModelOption[] = [];
    const seen = new Set<string>();

    for (const mId of fetched) {
      if (isNonChatOrTranscriptionModel(mId)) continue;
      const key = mId.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);

      const known = baseModelMap.get(key);
      if (known) {
        result.push(known);
      } else {
        result.push({
          id: mId,
          name: mId,
          tag: providerId === 'custom' ? 'Server Model' : 'Live Available'
        });
      }
    }

    return result.length > 0 ? result : baseModels;
  }

  return baseModels;
}

export function toFrontendProviderId(providerId?: string | null): string {
  const raw = (providerId || 'builtin-ai').trim().toLowerCase();
  if (raw === 'gemini' || raw === 'google') return 'google';
  if (raw === 'claude' || raw === 'anthropic') return 'anthropic';
  if (raw === 'custom-openai' || raw === 'custom') return 'custom';
  if (raw === 'builtin' || raw === 'builtin-ai') return 'builtin-ai';
  if (raw === 'openai' || raw === 'groq' || raw === 'openrouter' || raw === 'ollama') return raw;
  return 'builtin-ai';
}

export function getProviderDisplayName(providerId?: string | null): string {
  const norm = toFrontendProviderId(providerId);
  return AI_PROVIDERS_CONFIG.find(p => p.id === norm)?.name || 'Cloud AI Provider';
}

export function resolveModel(settings: AppSettings | null | undefined, agentId: string): ResolvedAIModel {
  const rawActive = settings?.activeAIProvider;
  const rawSummary = settings?.summaryProvider;
  let globalProviderId = (rawActive === 'builtin' || rawActive === 'builtin-ai')
    ? (rawSummary && rawSummary !== 'builtin-ai' && rawSummary !== 'builtin' ? toFrontendProviderId(rawSummary) : 'builtin-ai')
    : toFrontendProviderId(rawActive || (rawSummary && rawSummary !== 'builtin-ai' && rawSummary !== 'builtin' ? rawSummary : 'builtin-ai'));

  // If active is still builtin-ai but not connected, check if an API provider is configured
  if (globalProviderId === 'builtin-ai') {
    const builtinCred = settings?.aiProviders?.['builtin-ai'];
    if (!builtinCred || builtinCred.status !== 'connected') {
      const configuredApiProv = Object.keys(settings?.aiProviders || {}).find(p => {
        if (p === 'builtin-ai' || p === 'builtin') return false;
        const c = settings?.aiProviders?.[p];
        return c && (c.status === 'connected' || Boolean(c.apiKey));
      });
      if (configuredApiProv) {
        globalProviderId = toFrontendProviderId(configuredApiProv);
      }
    }
  }

  const globalProvDef = AI_PROVIDERS_CONFIG.find(p => p.id === globalProviderId) || AI_PROVIDERS_CONFIG[0];
  let globalModelId = settings?.selectedModel || globalProvDef.models[0]?.id || 'qwen3.5:4b';
  const globalCred = settings?.aiProviders?.[globalProviderId];

  if (!globalModelId || isNonChatOrTranscriptionModel(globalModelId)) {
    globalModelId = globalProvDef.models[0]?.id || 'qwen3.5:4b';
  }

  let isUsable = true;
  let status: AIConnectionStatus = globalCred?.status || (globalCred?.apiKey ? 'connected' : 'not_configured');
  let error: string | undefined = undefined;

  if (globalProviderId === 'builtin-ai') {
    status = globalCred?.status || 'connected';
    if (status === 'connected') {
      isUsable = true;
      error = undefined;
    } else if (status === 'loading' || status === 'testing') {
      isUsable = false;
      error = 'Local AI model initializing...';
    } else if (status === 'error') {
      isUsable = false;
      error = 'Local AI service connection error. Please verify engine status in Settings → AI Models.';
    } else {
      isUsable = false;
      error = 'AI model not installed. Install a model from Settings → AI Models to enable this feature.';
    }
  } else if (globalProviderId === 'ollama') {
    const fetched = globalCred?.fetchedModels || [];
    if (status !== 'connected' && fetched.length === 0) {
      status = 'not_configured';
      isUsable = false;
      error = `Ollama model '${globalModelId}' has not been verified. Click 'Test Connection' or 'Fetch Models'.`;
    } else if (fetched.length > 0 && !fetched.includes(globalModelId)) {
      status = 'invalid';
      isUsable = false;
      error = `Selected Ollama model '${globalModelId}' is not installed. Fetch models or choose another model.`;
    }
  } else if (globalProviderId === 'custom') {
    globalModelId = globalCred?.selectedModel || settings?.selectedModel || 'custom-model';
    const customUrl = globalCred?.baseUrl || globalProvDef.defaultEndpoint;
    if (customUrl && customUrl.trim().length > 0) {
      status = globalCred?.status || 'connected';
      isUsable = status !== 'invalid';
    } else {
      status = 'not_configured';
      isUsable = false;
      error = 'API Endpoint URL required for Custom OpenAI-Compatible Server.';
    }
  } else if (globalProvDef.requiresKey) {
    if (globalCred?.status === 'connected' || (globalCred?.apiKey && globalCred.apiKey.trim().length > 0)) {
      status = 'connected';
      isUsable = true;
      error = undefined;
    } else if (globalCred?.status === 'invalid') {
      status = 'invalid';
      isUsable = false;
      error = `Invalid API key for ${globalProvDef.name}. Please update your API key in Settings → AI Models.`;
    } else if (globalCred?.status === 'error') {
      status = 'error';
      isUsable = false;
      error = `${globalProvDef.name} service unavailable or connection error. Check connection in Settings → AI Models.`;
    } else {
      status = 'not_configured';
      isUsable = false;
      error = `API Key required for ${globalProvDef.name}. Please enter your API key in Settings.`;
    }
  }

  return {
    agentId,
    providerId: globalProviderId,
    providerName: globalProvDef.name,
    modelId: globalModelId,
    modelName: globalProvDef.models.find(m => m.id === globalModelId)?.name || globalModelId,
    apiKey: globalCred?.apiKey,
    baseUrl: globalCred?.baseUrl || globalProvDef.defaultEndpoint,
    status,
    statusMessage: error || globalCred?.statusMessage,
    isOverride: false,
    isUsable,
    error
  };
}

export function getActiveAIModel(settings?: AppSettings | null): ResolvedAIModel {
  return resolveModel(settings, 'global');
}

export function getEffectiveModelForAgent(settings?: AppSettings | null, agentId?: string): ResolvedAIModel {
  return resolveModel(settings, agentId || 'general');
}
