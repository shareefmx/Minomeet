// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import { afterAll, afterEach, expect, mock, test } from 'bun:test';
import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { AudioBackendSelector } from '../../src/components/AudioBackendSelector';

let audioDevices: Array<{ name: string; device_type: 'Input' | 'Output'; label?: string }> = [];
let backends: Array<{ id: string; name: string; description: string }> = [];
let currentBackend = 'coreaudio';
let failBackendUpdate = false;
let failDeviceFetch = false;
const audioLevelListeners = new Map<string, (event: any) => void>();
const listenMock = mock(async (name: string, callback: (event: any) => void) => {
  audioLevelListeners.set(name, callback);
  return () => audioLevelListeners.delete(name);
});
const analyticsTrack = mock(async (_event: string, _properties: Record<string, string>) => {});
const invokeMock = mock(async (command: string) => {
  if (command === 'get_audio_devices') {
    if (failDeviceFetch) throw new Error('audio inventory unavailable');
    return audioDevices;
  }
  if (command === 'get_audio_backend_info') return backends;
  if (command === 'get_current_audio_backend') return currentBackend;
  if (command === 'set_audio_backend') {
    if (failBackendUpdate) throw new Error('device unavailable');
    return null;
  }
  return [];
});
const originals = await Promise.all(['@tauri-apps/api/core', '@tauri-apps/api/event', '../../src/lib/analytics', '../../src/components/ui/tooltip', '../../src/components/ui/select'].map(async path =>
  [path, { ...await import(path) }] as const));
afterAll(() => { for (const [path, exports] of originals) mock.module(path, () => exports); });

mock.module('@tauri-apps/api/core', () => ({ invoke: invokeMock }));
mock.module('@tauri-apps/api/event', () => ({ listen: listenMock }));
mock.module('../../src/lib/analytics', () => ({ default: { track: analyticsTrack } }));
mock.module('../../src/components/ui/tooltip', () => ({ Tooltip: ({ children }: any) => <div>{children}</div>, TooltipTrigger: ({ children }: any) => <div>{children}</div>, TooltipContent: ({ children }: any) => <div>{children}</div> }));
mock.module('../../src/components/ui/select', () => ({
  Select: ({ children, value, onValueChange, disabled }: any) => React.createElement('div', {
    'data-testid': 'device-select',
    'data-value': value,
    'data-disabled': disabled,
    onValueChange,
  } as React.HTMLAttributes<HTMLDivElement>, children),
  SelectContent: ({ children }: any) => <div>{children}</div>,
  SelectItem: ({ children }: any) => <div>{children}</div>,
  SelectTrigger: ({ children }: any) => <div>{children}</div>,
  SelectValue: () => <span />,
}));
const { DeviceSelection } = await import('../../src/components/DeviceSelection');
const originalWindowDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'window');
let renderer: ReactTestRenderer | undefined;
afterEach(async () => {
  if (renderer) await act(async () => renderer!.unmount());
  audioDevices = [];
  backends = [];
  currentBackend = 'coreaudio';
  failBackendUpdate = false;
  failDeviceFetch = false;
  audioLevelListeners.clear();
  listenMock.mockClear();
  analyticsTrack.mockClear();
  if (originalWindowDescriptor) {
    Object.defineProperty(globalThis, 'window', originalWindowDescriptor);
  } else {
    Reflect.deleteProperty(globalThis, 'window');
  }
});
test('recording device settings render after loading without OS plugin internals', async () => {
  Object.defineProperty(globalThis, 'window', { configurable: true, writable: true, value: {} });
  await act(async () => {
    renderer = create(<DeviceSelection selectedDevices={{ micDevice: null, systemDevice: null }} onDeviceChange={() => {}} />);
  });
  expect(JSON.stringify(renderer!.toJSON())).toContain('System Audio');
});

test('unavailable saved selections remain selected without resetting preferences', async () => {
  Object.defineProperty(globalThis, 'window', { configurable: true, writable: true, value: {} });
  const changed = mock(() => {});
  await act(async () => {
    renderer = create(<DeviceSelection selectedDevices={{ micDevice: 'Old Mic (input)', systemDevice: null }} onDeviceChange={changed} />);
  });
  expect(JSON.stringify(renderer!.toJSON())).toContain('Old Mic (input)');
  expect(changed).not.toHaveBeenCalled();
});

test('refreshes device inventory and reports selected Bluetooth device metadata', async () => {
  audioDevices = [
    { name: 'AirPods Pro', label: 'AirPods Pro', device_type: 'Input' },
    { name: 'Built-in Output', device_type: 'Output' },
  ];
  Object.defineProperty(globalThis, 'window', { configurable: true, writable: true, value: {} });
  await act(async () => {
    renderer = create(<DeviceSelection selectedDevices={{ micDevice: null, systemDevice: null }} onDeviceChange={() => {}} />);
    await Promise.resolve();
  });

  expect(JSON.stringify(renderer!.toJSON())).toContain('AirPods Pro');
  expect(JSON.stringify(renderer!.toJSON())).toContain('Built-in Output');
  const refresh = renderer!.root.findAllByType('button').find((button) => button.props.onClick);
  expect(refresh).toBeDefined();
  await act(async () => {
    await refresh!.props.onClick();
  });
  expect(invokeMock).toHaveBeenCalledWith('get_audio_devices');
});

test('recovers from an unavailable audio inventory and exposes the error until refresh succeeds', async () => {
  failDeviceFetch = true;
  Object.defineProperty(globalThis, 'window', { configurable: true, writable: true, value: {} });
  await act(async () => {
    renderer = create(<DeviceSelection selectedDevices={{ micDevice: null, systemDevice: null }} onDeviceChange={() => {}} />);
    await Promise.resolve();
  });
  expect(JSON.stringify(renderer!.toJSON())).toContain('Failed to load audio devices');

  failDeviceFetch = false;
  audioDevices = [{ name: 'USB Microphone', device_type: 'Input' }];
  const refresh = renderer!.root.findAllByType('button').find((button) => button.props.onClick)!;
  await act(async () => refresh.props.onClick());
  expect(JSON.stringify(renderer!.toJSON())).toContain('USB Microphone');
  expect(JSON.stringify(renderer!.toJSON())).not.toContain('Failed to load audio devices');
});

test('updates device choices and reports Bluetooth, wired, and default selection metadata', async () => {
  audioDevices = [
    { name: 'mic-id-airpods', label: 'AirPods Pro', device_type: 'Input' },
    { name: 'wireless-mic', label: 'Wireless Headset', device_type: 'Input' },
    { name: 'studio-mic', label: 'Studio Microphone', device_type: 'Input' },
    { name: 'monitor-output', label: 'Bluetooth Monitor', device_type: 'Output' },
  ];
  Object.defineProperty(globalThis, 'window', { configurable: true, writable: true, value: {} });
  const changed = mock(() => {});
  await act(async () => {
    renderer = create(<DeviceSelection selectedDevices={{ micDevice: null, systemDevice: null }} onDeviceChange={changed} />);
    await Promise.resolve();
  });

  const selects = renderer!.root.findAllByProps({ 'data-testid': 'device-select' });
  expect(selects).toHaveLength(2);
  await act(async () => selects[0].props.onValueChange('device:mic-id-airpods'));
  expect(changed).toHaveBeenLastCalledWith({ micDevice: 'mic-id-airpods', systemDevice: null });
  expect(analyticsTrack).toHaveBeenLastCalledWith('microphone_selected', {
    device_category: 'airpods', is_bluetooth: 'true', has_system_audio: 'false',
  });

  await act(async () => selects[0].props.onValueChange('device:wireless-mic'));
  expect(analyticsTrack).toHaveBeenLastCalledWith('microphone_selected', {
    device_category: 'bluetooth', is_bluetooth: 'true', has_system_audio: 'false',
  });
  await act(async () => selects[0].props.onValueChange('device:studio-mic'));
  expect(analyticsTrack).toHaveBeenLastCalledWith('microphone_selected', {
    device_category: 'wired', is_bluetooth: 'false', has_system_audio: 'false',
  });
  await act(async () => selects[0].props.onValueChange('default:'));
  expect(analyticsTrack).toHaveBeenLastCalledWith('microphone_selected', {
    device_category: 'default', is_bluetooth: 'false', has_system_audio: 'false',
  });

  const callsBeforeInvalid = changed.mock.calls.length;
  await act(async () => selects[0].props.onValueChange('invalid-option'));
  expect(changed.mock.calls).toHaveLength(callsBeforeInvalid);

  await act(async () => selects[1].props.onValueChange('device:monitor-output'));
  expect(changed).toHaveBeenLastCalledWith({ micDevice: null, systemDevice: 'monitor-output' });
  expect(analyticsTrack).toHaveBeenLastCalledWith('system_audio_selected', {
    device_category: 'bluetooth', is_bluetooth: 'true', has_microphone: 'false',
  });
});

test('disables device controls and hides backend selection while capture settings are locked', async () => {
  Object.defineProperty(globalThis, 'window', { configurable: true, writable: true, value: {} });
  await act(async () => {
    renderer = create(<DeviceSelection selectedDevices={{ micDevice: null, systemDevice: null }} onDeviceChange={() => {}} disabled />);
    await Promise.resolve();
  });
  expect(renderer!.root.findAllByProps({ 'data-testid': 'device-select' }).every((node) => node.props['data-disabled'])).toBe(true);
  expect(JSON.stringify(renderer!.toJSON())).not.toContain('Audio Backend');
});

test('handles audio-level events and unregisters the listener on unmount', async () => {
  audioDevices = [{ name: 'mic-1', label: 'Desk microphone', device_type: 'Input' }];
  Object.defineProperty(globalThis, 'window', { configurable: true, writable: true, value: {} });
  await act(async () => {
    renderer = create(<DeviceSelection selectedDevices={{ micDevice: null, systemDevice: null }} onDeviceChange={() => {}} />);
    await Promise.resolve();
  });

  const onAudioLevels = audioLevelListeners.get('audio-levels');
  expect(onAudioLevels).toBeDefined();
  await act(async () => onAudioLevels!({ payload: {
    timestamp: 123,
    levels: [{ device_name: 'mic-1', device_type: 'Input', rms_level: 0.3, peak_level: 0.7, is_active: true }],
  } }));
  expect(audioLevelListeners.has('audio-levels')).toBe(true);

  await act(async () => renderer!.unmount());
  renderer = undefined;
  expect(audioLevelListeners.has('audio-levels')).toBe(false);
});

test('audio backend selector loads choices, applies changes, and reports failed changes', async () => {
  backends = [
    { id: 'coreaudio', name: 'Core Audio', description: 'Native capture' },
    { id: 'screencapturekit', name: 'Screen Capture Kit', description: 'System capture' },
    { id: 'pipewire', name: 'PipeWire', description: 'Linux capture' },
  ];
  const changed = mock(() => {});
  await act(async () => {
    renderer = create(<AudioBackendSelector onBackendChange={changed} />);
    await Promise.resolve();
  });
  expect(JSON.stringify(renderer!.toJSON())).toContain('Core Audio');
  const screenCapture = renderer!.root.findAllByType('input').find((input) => input.props.value === 'screencapturekit');
  expect(screenCapture?.props.disabled).toBe(true);
  const pipewire = renderer!.root.findAllByType('input').find((input) => input.props.value === 'pipewire');
  expect(pipewire).toBeDefined();

  await act(async () => {
    await pipewire!.props.onChange();
  });
  expect(changed).toHaveBeenCalledWith('pipewire');
  expect(invokeMock).toHaveBeenCalledWith('set_audio_backend', { backend: 'pipewire' });

  failBackendUpdate = true;
  await act(async () => {
    await pipewire!.props.onChange();
  });
  expect(JSON.stringify(renderer!.toJSON())).toContain('Failed to change backend');
});
