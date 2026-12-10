// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import React from 'react';
import { afterAll, expect, mock, test } from 'bun:test';
import { create } from 'react-test-renderer';

const primitivePackages = [
  '@radix-ui/react-dropdown-menu',
  '@radix-ui/react-dialog',
  '@radix-ui/react-select',
  'cmdk',
] as const;
const originals = await Promise.all(primitivePackages.map(async (name) => [name, { ...await import(name) }] as const));
afterAll(() => {
  for (const [name, exports] of originals) mock.module(name, () => exports);
});

function primitive(name: string) {
  const Component = React.forwardRef<HTMLElement, React.HTMLAttributes<HTMLElement>>(
    ({ children, ...props }, ref) => <div ref={ref as React.Ref<HTMLDivElement>} data-primitive={name} {...props}>{children}</div>,
  );
  Component.displayName = name;
  return Component;
}

function primitives(names: string[], prefix: string) {
  return Object.fromEntries(names.map((name) => [name, primitive(`${prefix}${name}`)]));
}

mock.module('@radix-ui/react-dropdown-menu', () => primitives([
  'Root', 'Trigger', 'Group', 'Portal', 'Sub', 'RadioGroup', 'SubTrigger', 'SubContent', 'Content', 'Item',
  'CheckboxItem', 'RadioItem', 'ItemIndicator', 'Label', 'Separator',
], 'Dropdown'));
mock.module('@radix-ui/react-dialog', () => primitives([
  'Root', 'Trigger', 'Portal', 'Close', 'Overlay', 'Content', 'Title', 'Description',
], 'Dialog'));
mock.module('@radix-ui/react-select', () => primitives([
  'Root', 'Group', 'Value', 'Trigger', 'Icon', 'ScrollUpButton', 'ScrollDownButton', 'Portal', 'Content',
  'Viewport', 'Label', 'Item', 'ItemIndicator', 'ItemText', 'Separator',
], 'Select'));
mock.module('cmdk', () => ({ Command: Object.assign(primitive('CommandPrimitive'), {
  displayName: 'CommandPrimitive',
  Input: primitive('CommandInputPrimitive'),
  List: primitive('CommandListPrimitive'),
  Empty: primitive('CommandEmptyPrimitive'),
  Group: primitive('CommandGroupPrimitive'),
  Separator: primitive('CommandSeparatorPrimitive'),
  Item: primitive('CommandItemPrimitive'),
}) }));

const dropdown = await import('../../src/components/ui/dropdown-menu');
const dialog = await import('../../src/components/ui/dialog');
const select = await import('../../src/components/ui/select');
const command = await import('../../src/components/ui/command');
const buttonGroup = await import('../../src/components/ui/button-group');

test('dropdown, dialog, select, and command wrappers forward props and apply their UI classes', () => {
  const tree = create(
    <>
      <dropdown.DropdownMenu>
        <dropdown.DropdownMenuTrigger aria-label="open actions">Actions</dropdown.DropdownMenuTrigger>
        <dropdown.DropdownMenuGroup>
          <dropdown.DropdownMenuPortal>
            <dropdown.DropdownMenuContent sideOffset={12} data-testid="menu-content">
              <dropdown.DropdownMenuLabel inset>Actions</dropdown.DropdownMenuLabel>
              <dropdown.DropdownMenuItem inset data-testid="menu-item">Open</dropdown.DropdownMenuItem>
              <dropdown.DropdownMenuCheckboxItem checked data-testid="menu-check">Pinned</dropdown.DropdownMenuCheckboxItem>
              <dropdown.DropdownMenuRadioGroup value="all">
                <dropdown.DropdownMenuRadioItem value="all">All meetings</dropdown.DropdownMenuRadioItem>
              </dropdown.DropdownMenuRadioGroup>
              <dropdown.DropdownMenuSeparator />
              <dropdown.DropdownMenuSub>
                <dropdown.DropdownMenuSubTrigger inset>More</dropdown.DropdownMenuSubTrigger>
                <dropdown.DropdownMenuSubContent>Details</dropdown.DropdownMenuSubContent>
              </dropdown.DropdownMenuSub>
              <dropdown.DropdownMenuShortcut>⌘K</dropdown.DropdownMenuShortcut>
            </dropdown.DropdownMenuContent>
          </dropdown.DropdownMenuPortal>
        </dropdown.DropdownMenuGroup>
      </dropdown.DropdownMenu>

      <dialog.Dialog open>
        <dialog.DialogTrigger>Open dialog</dialog.DialogTrigger>
        <dialog.DialogContent aria-label="Meeting details" data-testid="dialog-content">
          <dialog.DialogHeader><dialog.DialogTitle>Meeting details</dialog.DialogTitle></dialog.DialogHeader>
          <dialog.DialogDescription>Update the meeting.</dialog.DialogDescription>
          <dialog.DialogFooter><dialog.DialogClose>Close</dialog.DialogClose></dialog.DialogFooter>
        </dialog.DialogContent>
      </dialog.Dialog>

      <select.Select value="recent">
        <select.SelectTrigger aria-label="Sort meetings"><select.SelectValue placeholder="Choose sort" /></select.SelectTrigger>
        <select.SelectContent position="popper">
          <select.SelectGroup>
            <select.SelectLabel>Sort by</select.SelectLabel>
            <select.SelectItem value="recent">Most recent</select.SelectItem>
            <select.SelectSeparator />
            <select.SelectItem value="title">Title</select.SelectItem>
          </select.SelectGroup>
        </select.SelectContent>
      </select.Select>

      <command.CommandDialog open>
        <command.CommandInput placeholder="Search meetings" />
        <command.CommandList>
          <command.CommandEmpty>No meetings found</command.CommandEmpty>
          <command.CommandGroup heading="Meetings">
            <command.CommandItem value="planning">Planning</command.CommandItem>
            <command.CommandSeparator />
            <command.CommandShortcut>↵</command.CommandShortcut>
          </command.CommandGroup>
        </command.CommandList>
      </command.CommandDialog>
    </>,
  );

  const menuContent = tree.root.findByProps({ 'data-primitive': 'DropdownContent' });
  expect(menuContent.props.sideOffset).toBe(12);
  expect(menuContent.props.className).toContain('z-50');
  expect(tree.root.findByProps({ 'data-primitive': 'DropdownItem' }).props.className).toContain('pl-8');
  expect(tree.root.findByProps({ 'data-primitive': 'DropdownCheckboxItem' }).props.checked).toBe(true);
  const dialogContent = tree.root.findAllByProps({ 'data-primitive': 'DialogContent' }).find((node) => node.props['aria-label'] === 'Meeting details');
  expect(dialogContent?.props.className).toContain('max-w-lg');
  expect(dialogContent?.props['aria-label']).toBe('Meeting details');
  expect(tree.root.findByProps({ 'data-primitive': 'SelectTrigger' }).props.className).toContain('justify-between');
  expect(tree.root.findByProps({ 'data-primitive': 'CommandInputPrimitive' }).props.className).toContain('h-10');
  expect(tree.root.findAllByProps({ 'data-primitive': 'SelectScrollUpButton' })).toHaveLength(1);
  expect(tree.root.findAllByProps({ 'data-primitive': 'SelectScrollDownButton' })).toHaveLength(1);
  expect(tree.root.findAllByProps({ 'data-primitive': 'CommandItemPrimitive' })[0].props.value).toBe('planning');
});

test('button group variants, text slots, and separators preserve accessible layout props', () => {
  const tree = create(
    <>
      <buttonGroup.ButtonGroup data-testid="horizontal-group" aria-label="Transcript actions">
        <buttonGroup.ButtonGroupText data-testid="group-help">Copy selected text</buttonGroup.ButtonGroupText>
      </buttonGroup.ButtonGroup>
      <buttonGroup.ButtonGroup orientation="vertical" className="custom-group" data-testid="vertical-group">
        <buttonGroup.ButtonGroupText asChild>
          <span data-testid="slotted-help">Model actions</span>
        </buttonGroup.ButtonGroupText>
        <buttonGroup.ButtonGroupSeparator data-testid="group-separator" />
      </buttonGroup.ButtonGroup>
    </>,
  );

  const horizontal = tree.root.findAllByProps({ 'data-testid': 'horizontal-group' }).find((node) => node.type === 'div')!;
  expect(horizontal.props.role).toBe('group');
  expect(horizontal.props['data-orientation']).toBeUndefined();
  expect(horizontal.props.className).toContain('flex');
  expect(tree.root.findAllByProps({ 'data-testid': 'group-help' }).find((node) => node.type === 'div')?.props.className).toContain('rounded-md');

  const vertical = tree.root.findAllByProps({ 'data-testid': 'vertical-group' }).find((node) => node.type === 'div')!;
  expect(vertical.props['data-orientation']).toBe('vertical');
  expect(vertical.props.className).toContain('flex-col');
  expect(vertical.props.className).toContain('custom-group');
  expect(tree.root.findAllByProps({ 'data-testid': 'slotted-help' }).find((node) => node.type === 'span')?.props.className).toContain('flex');

  const separator = tree.root.findAllByProps({ 'data-testid': 'group-separator' }).find((node) => node.type === 'div')!;
  expect(separator.props['data-slot']).toBe('button-group-separator');
  expect(separator.props['data-orientation']).toBe('vertical');
  expect(separator.props.className).toContain('self-stretch');
  expect(buttonGroup.buttonGroupVariants({ orientation: 'vertical' })).toContain('flex-col');
});
