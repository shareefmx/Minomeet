// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import { afterAll, afterEach, expect, mock, test } from 'bun:test';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
const originals = await Promise.all(['@tauri-apps/api/core', '@tauri-apps/api/event', '../../src/lib/analytics', '../../src/components/ui/tooltip', '../../src/components/ui/select'].map(async path =>
  [path, { ...await import(path) }] as const));
afterAll(() => { for (const [path, exports] of originals) mock.module(path, () => exports); });

mock.module('@tauri-apps/api/core', () => ({ invoke: mock(async () => []) }));
mock.module('@tauri-apps/api/event', () => ({ listen: mock(async () => () => {}) }));
mock.module('../../src/lib/analytics', () => ({ default: { track: async () => {} } }));
mock.module('../../src/components/ui/tooltip', () => ({ Tooltip: ({ children }: any) => <div>{children}</div>, TooltipTrigger: ({ children }: any) => <div>{children}</div>, TooltipContent: ({ children }: any) => <div>{children}</div> }));
mock.module('../../src/components/ui/select', () => ({
  Select: ({ children }: any) => <div>{children}</div>,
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
