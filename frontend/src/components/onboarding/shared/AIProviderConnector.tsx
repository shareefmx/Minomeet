'use client';

import React, { useState } from 'react';
import { Key, Eye, EyeOff, CheckCircle2, AlertCircle, Loader2, Sparkles, ShieldCheck } from 'lucide-react';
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
  onTestResult: (success: boolean, error?: string) => void;
  testStatus: 'not_tested' | 'testing' | 'connected' | 'error';
  errorMessage?: string;
}

const PROVIDERS = [
  { id: 'openai', name: 'OpenAI', defaultModel: 'gpt-4o-mini', placeholder: 'sk-...' },
  { id: 'claude', name: 'Anthropic (Claude)', defaultModel: 'claude-3-5-haiku-latest', placeholder: 'sk-ant-...' },
  { id: 'gemini', name: 'Google Gemini', defaultModel: 'gemini-1.5-flash', placeholder: 'AIza...' },
  { id: 'groq', name: 'Groq', defaultModel: 'llama-3.3-70b-versatile', placeholder: 'gsk_...' },
  { id: 'openrouter', name: 'OpenRouter', defaultModel: 'meta-llama/llama-3.3-70b-instruct', placeholder: 'sk-or-...' },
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
  onTestResult,
  testStatus,
  errorMessage,
}) => {
  const [showKey, setShowKey] = useState(false);
  const [availableModels, setAvailableModels] = useState<string[]>([]);
  const [isLoadingModels, setIsLoadingModels] = useState(false);

  const selectedProviderMeta = PROVIDERS.find(p => p.id === provider) || PROVIDERS[0];

  const handleProviderSelect = (newProvider: string) => {
    onProviderChange(newProvider);
    const meta = PROVIDERS.find(p => p.id === newProvider);
    if (meta) {
      onModelChange(meta.defaultModel);
    }
    setAvailableModels([]);
    onTestResult(false);
  };

  const handleTestConnection = async () => {
    if (!apiKey.trim()) {
      onTestResult(false, 'Please enter an API key');
      return;
    }

    try {
      setIsLoadingModels(true);
      const res = await api.testAIConnection({
        provider,
        apiKey: apiKey.trim(),
        model: model || selectedProviderMeta.defaultModel,
        baseUrl: endpoint,
      });

      if (res.success || res.status === 'connected') {
        onTestResult(true);
        // Try fetching provider models
        try {
          const modelsRes = await api.fetchAIProviderModels({
            provider,
            apiKey: apiKey.trim(),
            baseUrl: endpoint,
          });
          if (modelsRes.success && modelsRes.models && modelsRes.models.length > 0) {
            setAvailableModels(modelsRes.models);
            if (!modelsRes.models.includes(model)) {
              onModelChange(modelsRes.models[0]);
            }
          }
        } catch {
          // Keep default model if fetch fails
        }
      } else {
        onTestResult(false, res.message || 'Connection test failed');
      }
    } catch (err: any) {
      onTestResult(false, err.message || 'Connection test failed');
    } finally {
      setIsLoadingModels(false);
    }
  };

  return (
    <div className="bg-white rounded-2xl border border-gray-200/90 shadow-2xs p-5 space-y-4 text-left">
      <div className="flex items-center justify-between pb-1 border-b border-gray-100">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center">
            <Key className="w-4 h-4" />
          </div>
          <div>
            <h3 className="font-semibold text-gray-900 text-sm">Connect Your AI Provider</h3>
            <p className="text-xs text-gray-500">Only summary prompts use your key</p>
          </div>
        </div>
        {testStatus === 'connected' && (
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium bg-emerald-50 text-emerald-700 border border-emerald-200">
            <CheckCircle2 className="w-3.5 h-3.5" />
            Connected
          </span>
        )}
      </div>

      {/* Provider Selector */}
      <div className="space-y-1.5">
        <Label className="text-xs font-medium text-gray-700">Provider</Label>
        <Select value={provider} onValueChange={handleProviderSelect}>
          <SelectTrigger className="w-full h-9 text-xs rounded-lg border-gray-200 bg-white">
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
          <span className="text-[11px] text-gray-400">Stored safely in macOS Keychain</span>
        </div>
        <div className="relative">
          <Input
            type={showKey ? 'text' : 'password'}
            value={apiKey}
            onChange={(e) => onApiKeyChange(e.target.value)}
            placeholder={selectedProviderMeta.placeholder}
            className="w-full h-9 text-xs pr-9 rounded-lg border-gray-200 bg-white font-mono"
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

      {/* Model Selection */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between">
          <Label className="text-xs font-medium text-gray-700">Summary Model</Label>
          {availableModels.length > 0 && (
            <span className="text-[11px] text-gray-400">{availableModels.length} models available</span>
          )}
        </div>
        {availableModels.length > 0 ? (
          <Select value={model} onValueChange={onModelChange}>
            <SelectTrigger className="w-full h-9 text-xs rounded-lg border-gray-200 bg-white font-mono">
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
          <Input
            value={model}
            onChange={(e) => onModelChange(e.target.value)}
            placeholder={selectedProviderMeta.defaultModel}
            className="w-full h-9 text-xs rounded-lg border-gray-200 bg-white font-mono"
          />
        )}
      </div>

      {/* Test Connection Button */}
      <div className="pt-1 flex items-center justify-between gap-3">
        <Button
          type="button"
          onClick={handleTestConnection}
          disabled={!apiKey.trim() || testStatus === 'testing' || isLoadingModels}
          variant="outline"
          className="h-8.5 px-4 text-xs font-medium rounded-lg border-gray-300 hover:bg-gray-50 text-gray-700 cursor-pointer"
        >
          {testStatus === 'testing' || isLoadingModels ? (
            <>
              <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />
              Testing...
            </>
          ) : (
            'Test Connection'
          )}
        </Button>

        {testStatus === 'connected' && (
          <span className="text-xs text-emerald-600 font-medium flex items-center gap-1">
            <CheckCircle2 className="w-3.5 h-3.5" />
            Key verified successfully
          </span>
        )}
      </div>

      {/* Error Message */}
      {testStatus === 'error' && errorMessage && (
        <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 flex items-start gap-2">
          <AlertCircle className="w-4 h-4 text-red-600 flex-shrink-0 mt-0.5" />
          <p className="text-xs text-red-700 leading-tight">{errorMessage}</p>
        </div>
      )}

      {/* Honest Privacy Note */}
      <div className="p-3 bg-blue-50/60 rounded-xl border border-blue-100 flex items-start gap-2.5">
        <ShieldCheck className="w-4 h-4 text-blue-600 flex-shrink-0 mt-0.5" />
        <p className="text-[11px] text-blue-900 leading-relaxed">
          <strong>Privacy Note:</strong> Speech-to-text audio processing is 100% on-device (audio never leaves your Mac). Only the transcribed text is sent to {selectedProviderMeta.name} to generate executive minutes.
        </p>
      </div>
    </div>
  );
};
