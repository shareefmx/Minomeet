// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import { DefaultLlmStatus } from '../services/api';
import { getProviderDisplayName, toFrontendProviderId } from './aiModelConfig';

export type DefaultLlmCardTone = 'ready' | 'warning' | 'error' | 'unconfigured';

export interface DefaultLlmCardState {
  loading: boolean;
  configured: boolean;
  providerName: string;
  kind: 'cloud' | 'local';
  model: string;
  modelDisplayName: string;
  statusTone: DefaultLlmCardTone;
  statusLabel: string;
  actionLabel: 'Change' | 'Set up';
  tooltipReason?: string;
}

export function resolveDefaultLlmCardState(
  status: DefaultLlmStatus | null,
  loading: boolean
): DefaultLlmCardState {
  if (loading && !status) {
    return {
      loading: true,
      configured: false,
      providerName: 'Loading',
      kind: 'local',
      model: '',
      modelDisplayName: '',
      statusTone: 'unconfigured',
      statusLabel: 'Checking...',
      actionLabel: 'Set up'
    };
  }

  if (!status || !status.provider || !status.model) {
    return {
      loading: false,
      configured: false,
      providerName: 'None',
      kind: 'local',
      model: '',
      modelDisplayName: '',
      statusTone: 'unconfigured',
      statusLabel: 'Not set up',
      actionLabel: 'Set up'
    };
  }

  const normFrontend = toFrontendProviderId(status.frontendProvider || status.provider);
  const kind: 'cloud' | 'local' =
    status.kind === 'cloud' || status.kind === 'local'
      ? status.kind
      : normFrontend === 'builtin-ai' || normFrontend === 'ollama'
      ? 'local'
      : 'cloud';

  const providerName =
    status.providerName ||
    (normFrontend === 'builtin-ai' ? 'Built-in (Local)' : getProviderDisplayName(normFrontend));

  const model = status.model.trim();
  const modelDisplayName = (status.modelDisplayName || model).trim();
  const reason = (status.reason || status.lastError || '').trim();
  const reasonLower = reason.toLowerCase();
  const checkFailed = status.lastCheckOk === false || status.lastOk === false;

  if (status.ready) {
    return {
      loading: false,
      configured: true,
      providerName,
      kind,
      model,
      modelDisplayName,
      statusTone: 'ready',
      statusLabel: 'Ready',
      actionLabel: 'Change'
    };
  }

  if (kind === 'cloud' && !status.keyPresent) {
    return {
      loading: false,
      configured: true,
      providerName,
      kind,
      model,
      modelDisplayName,
      statusTone: 'warning',
      statusLabel: 'Key missing',
      actionLabel: 'Change',
      tooltipReason: reason || 'No API key saved'
    };
  }

  if (kind === 'local' && (reasonLower.includes('not installed') || reasonLower.includes('missing'))) {
    return {
      loading: false,
      configured: true,
      providerName,
      kind,
      model,
      modelDisplayName,
      statusTone: 'warning',
      statusLabel: 'Model not installed',
      actionLabel: 'Change',
      tooltipReason: reason || 'Built-in model not installed'
    };
  }

  if (checkFailed) {
    const shortReason = reason
      ? reason.replace(/^AI not working:\s*/i, '').slice(0, 48)
      : 'Check failed';
    return {
      loading: false,
      configured: true,
      providerName,
      kind,
      model,
      modelDisplayName,
      statusTone: 'error',
      statusLabel: `Not working: ${shortReason}`,
      actionLabel: 'Change',
      tooltipReason: reason
    };
  }

  return {
    loading: false,
    configured: true,
    providerName,
    kind,
    model,
    modelDisplayName,
    statusTone: 'warning',
    statusLabel: reason ? reason.slice(0, 42) : 'Not tested',
    actionLabel: 'Change',
    tooltipReason: reason || 'Connection not tested yet'
  };
}
