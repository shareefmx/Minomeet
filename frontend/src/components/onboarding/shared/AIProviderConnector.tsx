'use client';
// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import { getErrorMessage, isAbortError } from '@/utils/errors';
import React, { useState } from 'react';
import { Key, Eye, EyeOff, CheckCircle2, AlertCircle, Loader2, Sparkles, ShieldCheck, WifiOff, RefreshCw } from 'lucide-react';
import { api } from '@/services/api';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

export interface AIProviderConnectorProps {
  provider: string;
  apiKey: string;
  model: string;
  endpoint?: string;
  onProviderChange: (provider: string) => void;
  onApiKeyChange: (key: string) => void;
  onModelChange: (model: string) => void;
  onEndpointChange?: (endpoint: string) => void;
  onTestStart?: () => void;
  onTestResult: (success: boolean, error?: string) => void;
  onModelsFetched?: (models: string[]) => void;
  testStatus: 'not_tested' | 'testing' | 'connected' | 'error';
  errorMessage?: string;
}

const PROVIDERS = [
  { id: 'openai', name: 'OpenAI', defaultModel: 'gpt-4o-mini', placeholder: 'sk-...' },
  { id: 'claude', name: 'Anthropic Claude', defaultModel: 'claude-3-5-haiku-latest', placeholder: 'sk-ant-...' },
  { id: 'gemini', name: 'Google Gemini', defaultModel: 'gemini-1.5-flash', placeholder: 'AIza...' },
  { id: 'groq', name: 'Groq', defaultModel: 'llama-3.3-70b-versatile', placeholder: 'gsk_...' },
  { id: 'openrouter', name: 'OpenRouter', defaultModel: 'meta-llama/llama-3.3-70b-instruct', placeholder: 'sk-or-...' },
  { id: 'custom', name: 'Custom (OpenAI-compatible)', defaultModel: 'default', placeholder: 'Custom API Key' },
];

export const AIProviderConnector: React.FC<AIProviderConnectorProps> = ({
  provider,
  apiKey,
  model,
  endpoint,
  onProviderChange,
  onApiKeyChange,
  onModelChange,
  onEndpointChange,
  onTestStart,
  onTestResult,
  onModelsFetched,
  testStatus,
  errorMessage,
}) => {
  const [showKey, setShowKey] = useState(false);
  const [availableModels, setAvailableModels] = useState<string[]>([]);
  const [isLoadingModels, setIsLoadingModels] = useState(false);
  const [latencyMs, setLatencyMs] = useState<number | null>(null);
  const [isOffline, setIsOffline] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);

  const selectedProviderMeta = PROVIDERS.find(p => p.id === provider) || PROVIDERS[0];

  const handleProviderSelect = (newProvider: string) => {
    onProviderChange(newProvider);
    const meta = PROVIDERS.find(p => p.id === newProvider);
    if (meta) {
      onModelChange(meta.defaultModel);
    }
    setAvailableModels([]);
    setLatencyMs(null);
    setIsOffline(false);
    setFetchError(null);
    onTestResult(false);
  };

  const handleTestConnection = async () => {
    if (!apiKey.trim()) {
      onTestResult(false, 'Please enter an API key');
      return;
    }

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setIsOffline(true);
      onTestResult(false, 'You appear to be offline');
      return;
    }

    try {
      setIsOffline(false);
      setFetchError(null);
      onTestStart?.();
      const startTime = performance.now();
      const res = await api.testAIConnection({
        provider,
        apiKey: apiKey.trim(),
        model: model || selectedProviderMeta.defaultModel,
        baseUrl: endpoint,
      });
      const elapsed = Math.round(performance.now() - startTime);

      if (res.success || res.status === 'connected') {
        setLatencyMs(elapsed);
        onTestResult(true);
      } else {
        setLatencyMs(null);
        onTestResult(false, res.message || 'Connection test failed');
      }
    } catch (err: unknown) {
      setLatencyMs(null);
      const msg = getErrorMessage(err) || String(err);
      if (msg.toLowerCase().includes('network') || msg.toLowerCase().includes('offline')) {
        setIsOffline(true);
      }
      onTestResult(false, msg || 'Connection test failed');
    }
  };

  const handleFetchModels = async () => {
    if (!apiKey.trim()) {
      onTestResult(false, 'Please enter an API key first');
      return;
    }

    try {
      setIsLoadingModels(true);
      setFetchError(null);
      const modelsRes = await api.fetchAIProviderModels({
        provider,
        apiKey: apiKey.trim(),
        baseUrl: endpoint,
      });

      if (modelsRes.success && modelsRes.models && modelsRes.models.length > 0) {
        setAvailableModels(modelsRes.models);
        onModelsFetched?.(modelsRes.models);
        if (!modelsRes.models.includes(model)) {
          onModelChange(modelsRes.models[0]);
        }
      } else {
        const fallback = [selectedProviderMeta.defaultModel];
        setAvailableModels(fallback);
        onModelsFetched?.(fallback);
        if (modelsRes.error) {
          setFetchError(modelsRes.error);
        }
      }
    } catch (err: unknown) {
      console.warn('[AIProviderConnector] Failed to fetch models:', err);
      setAvailableModels([selectedProviderMeta.defaultModel]);
      setFetchError(getErrorMessage(err) || 'Could not fetch model list; using default model.');
    } finally {
      setIsLoadingModels(false);
    }
  };

  return (
    <div className="bg-white rounded-2xl border border-[#e5e7eb] shadow-sm p-5 space-y-4 text-left">
      <div className="flex items-center justify-between pb-2 border-b border-gray-100">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#eff6ff] text-[#2563eb] flex items-center justify-center flex-shrink-0">
            <Key className="w-5 h-5 stroke-[1.75]" />
          </div>
          <div>
            <h3 className="font-semibold text-gray-900 text-sm">Connect your AI provider</h3>
            <p className="text-xs text-gray-500">Only summary prompts use your key</p>
          </div>
        </div>

        {/* Status Badges */}
        {isOffline ? (
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium bg-amber-50 text-amber-800 border border-amber-200">
            <WifiOff className="w-3.5 h-3.5" />
            Offline
          </span>
        ) : testStatus === 'connected' ? (
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium bg-emerald-50 text-emerald-700 border border-emerald-200">
            <CheckCircle2 className="w-3.5 h-3.5" />
            Connected {latencyMs !== null ? `(${latencyMs}ms)` : ''}
          </span>
        ) : testStatus === 'error' ? (
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium bg-red-50 text-red-700 border border-red-200">
            <AlertCircle className="w-3.5 h-3.5" />
            Error
          </span>
        ) : null}
      </div>

      {/* Provider Selector */}
      <div className="space-y-1.5">
        <Label className="text-xs font-medium text-gray-700">Provider</Label>
        <Select value={provider} onValueChange={handleProviderSelect}>
          <SelectTrigger className="w-full h-9 text-xs rounded-xl border-gray-200 bg-white">
            <SelectValue placeholder="Select provider" />
          </SelectTrigger>
          <SelectContent className="bg-white">
            {PROVIDERS.map((p) => (
              <SelectItem key={p.id} value={p.id} className="text-xs">
                {p.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {/* API Key Input */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between">
          <Label className="text-xs font-medium text-gray-700">API Key</Label>
          <span className="text-[11px] text-gray-400">Stored safely on your device</span>
        </div>
        <div className="relative">
          <Input
            type={showKey ? 'text' : 'password'}
            value={apiKey}
            onChange={(e) => {
              onApiKeyChange(e.target.value);
              if (testStatus === 'connected' || testStatus === 'error') {
                setLatencyMs(null);
                onTestResult(false);
              }
            }}
            placeholder={selectedProviderMeta.placeholder}
            className="w-full h-9 text-xs pr-9 rounded-xl border-gray-200 bg-white font-mono"
            autoComplete="off"
            spellCheck="false"
          />
          <button
            type="button"
            onClick={() => setShowKey(!showKey)}
            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 transition cursor-pointer"
          >
            {showKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {/* Optional Endpoint for Custom */}
      {provider === 'custom' && (
        <div className="space-y-1.5">
          <Label className="text-xs font-medium text-gray-700">Custom Base URL (optional)</Label>
          <Input
            type="text"
            value={endpoint || ''}
            onChange={(e) => {
              onEndpointChange?.(e.target.value);
              if (testStatus === 'connected' || testStatus === 'error') {
                setLatencyMs(null);
                onTestResult(false);
              }
            }}
            placeholder="https://api.custom-ai.com/v1"
            className="w-full h-9 text-xs rounded-xl border-gray-200 bg-white font-mono"
          />
        </div>
      )}

      {/* Model Selection - Disabled until models fetched */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between">
          <Label className="text-xs font-medium text-gray-700">Summary Model</Label>
          {availableModels.length > 0 ? (
            <span className="text-[11px] text-gray-400">{availableModels.length} models fetched</span>
          ) : (
            <span className="text-[11px] text-gray-400 font-mono">Default: {model || selectedProviderMeta.defaultModel}</span>
          )}
        </div>
        {availableModels.length > 0 ? (
          <Select
            value={model}
            onValueChange={(nextModel) => {
              onModelChange(nextModel);
              if (testStatus === 'connected' || testStatus === 'error') {
                setLatencyMs(null);
                onTestResult(false);
              }
            }}
          >
            <SelectTrigger className="w-full h-9 text-xs rounded-xl border-gray-200 bg-white font-mono">
              <SelectValue placeholder="Select model" />
            </SelectTrigger>
            <SelectContent className="bg-white max-h-56">
              {availableModels.map((m) => (
                <SelectItem key={m} value={m} className="text-xs font-mono">
                  {m}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : (
          <Select disabled value="">
            <SelectTrigger className="w-full h-9 text-xs rounded-xl border-gray-200 bg-gray-50 text-gray-400 font-mono">
              <SelectValue placeholder="Fetch models to select" />
            </SelectTrigger>
            <SelectContent className="bg-white" />
          </Select>
        )}
        {fetchError && (
          <p className="text-[11px] text-amber-700">{fetchError}</p>
        )}
      </div>

      {/* Action Buttons: Test Connection & Fetch Models */}
      <div className="pt-1 flex items-center justify-between gap-2.5">
        <div className="flex items-center gap-2">
          <Button
            type="button"
            onClick={handleTestConnection}
            disabled={!apiKey.trim() || testStatus === 'testing'}
            variant="outline"
            className="h-8.5 px-3.5 text-xs font-medium rounded-xl border-gray-300 hover:bg-gray-50 text-gray-700 cursor-pointer"
          >
            {testStatus === 'testing' ? (
              <>
                <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />
                Testing...
              </>
            ) : (
              'Test Connection'
            )}
          </Button>

          <Button
            type="button"
            onClick={handleFetchModels}
            disabled={!apiKey.trim() || isLoadingModels}
            variant="outline"
            className="h-8.5 px-3.5 text-xs font-medium rounded-xl border-gray-300 hover:bg-gray-50 text-gray-700 cursor-pointer"
          >
            {isLoadingModels ? (
              <>
                <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />
                Fetching...
              </>
            ) : (
              <>
                <RefreshCw className="w-3.5 h-3.5 mr-1.5" />
                Fetch Models
              </>
            )}
          </Button>
        </div>

        {testStatus === 'connected' && (
          <span className="text-xs text-emerald-600 font-medium flex items-center gap-1">
            <CheckCircle2 className="w-3.5 h-3.5" />
            Verified
          </span>
        )}
      </div>

      {/* Real Provider Error Message */}
      {testStatus === 'error' && errorMessage && (
        <div className="p-3 rounded-xl bg-red-50 border border-red-200 flex items-start gap-2.5">
          <AlertCircle className="w-4 h-4 text-red-600 flex-shrink-0 mt-0.5" />
          <p className="text-xs text-red-700 leading-tight">{errorMessage}</p>
        </div>
      )}

      {/* Honest Privacy Note */}
      <div className="p-3 bg-[#eff6ff] rounded-xl border border-blue-100 flex items-start gap-2.5">
        <ShieldCheck className="w-4 h-4 text-[#2563eb] flex-shrink-0 mt-0.5" />
        <p className="text-[11px] text-[#1e3a8a] leading-relaxed">
          <strong>Privacy Note:</strong> Speech-to-text audio processing is 100% on-device (audio never leaves your device). Only the transcribed text is sent to {selectedProviderMeta.name} to generate executive minutes.
        </p>
      </div>
    </div>
  );
};
