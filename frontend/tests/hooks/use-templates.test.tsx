// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import React from 'react';
import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

interface TemplateSummary {
  id: string;
  name: string;
  description: string;
}

const originalCore = { ...(await import('@tauri-apps/api/core')) };
let templateReply: TemplateSummary[] = [];
let fetchError: Error | undefined;
const invoked: string[] = [];
const invoke = mock(async (command: string): Promise<unknown> => {
  invoked.push(command);
  if (fetchError) throw fetchError;
  return templateReply;
});
const toastSuccess = mock();
const trackFeatureUsed = mock();

mock.module('@tauri-apps/api/core', () => ({ ...originalCore, invoke }));
mock.module('sonner', () => ({ toast: { success: toastSuccess } }));
mock.module('@/lib/analytics', () => ({ default: { trackFeatureUsed } }));
const { useTemplates } = await import('../../src/hooks/meeting-details/useTemplates');

let state!: ReturnType<typeof useTemplates>;
let renderer: ReactTestRenderer | undefined;
let consoleErrors: unknown[][] = [];
const originalConsole = { log: console.log, error: console.error };

function HookHarness() {
  state = useTemplates();
  return <output>{state.selectedTemplate}</output>;
}

async function mountHook() {
  await act(async () => {
    renderer = create(<HookHarness />);
  });
}

beforeEach(() => {
  templateReply = [];
  fetchError = undefined;
  invoked.length = 0;
  consoleErrors = [];
  invoke.mockClear();
  toastSuccess.mockClear();
  trackFeatureUsed.mockClear();
  console.log = () => undefined;
  console.error = (...args: unknown[]) => { consoleErrors.push(args); };
});

afterEach(async () => {
  if (renderer) await act(async () => renderer!.unmount());
  renderer = undefined;
  console.log = originalConsole.log;
  console.error = originalConsole.error;
});

describe('useTemplates', () => {
  it('loads available templates and reports a selected template', async () => {
    templateReply = [
      { id: 'standard_meeting', name: 'Standard Meeting', description: 'General notes' },
      { id: 'project_review', name: 'Project Review', description: 'Milestones and owners' },
    ];

    await mountHook();

    expect(invoked).toEqual(['api_list_templates']);
    expect(state.availableTemplates).toEqual(templateReply);
    expect(state.selectedTemplate).toBe('standard_meeting');

    act(() => state.handleTemplateSelection('project_review', 'Project Review'));

    expect(state.selectedTemplate).toBe('project_review');
    expect(toastSuccess).toHaveBeenCalledWith('Template selected', {
      description: 'Using "Project Review" template for summary generation',
    });
    expect(trackFeatureUsed).toHaveBeenCalledWith('template_selected');
  });

  it('keeps the default state and logs when template loading fails', async () => {
    fetchError = new Error('template service unavailable');

    await mountHook();

    expect(invoked).toEqual(['api_list_templates']);
    expect(state.availableTemplates).toEqual([]);
    expect(state.selectedTemplate).toBe('standard_meeting');
    expect(consoleErrors).toEqual([['Failed to fetch templates:', fetchError]]);
  });
});
