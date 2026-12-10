"use client";
// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import { useState, useEffect, useCallback, useRef, forwardRef, useImperativeHandle, useMemo } from 'react';
import { Summary, SummaryDataResponse, BlockNoteBlock } from '@/types';
import { AISummary } from './index';
import type { Block, PartialBlock } from '@blocknote/core';
import { useCreateBlockNote } from '@blocknote/react';
import { BlockNoteView } from '@blocknote/shadcn';
import { blocksToMarkdownSafely } from '@/lib/blocknote-markdown';
import "@blocknote/shadcn/style.css";

interface BlockNoteSummaryViewProps {
  summaryData: SummaryDataResponse | Summary | null;
  onSave?: (data: { markdown?: string; summary_json?: BlockNoteBlock[] }) => Promise<void>;
  onSummaryChange?: (summary: Summary) => void;
  status?: 'idle' | 'processing' | 'summarizing' | 'regenerating' | 'completed' | 'error';
  error?: string | null;
  onRegenerateSummary?: () => void;
  meeting?: {
    id: string;
    title: string;
    created_at: string;
  };
  onDirtyChange?: (isDirty: boolean) => void;
}

export interface BlockNoteSummaryViewRef {
  saveSummary: () => Promise<void>;
  getMarkdown: () => Promise<string>;
  isDirty: boolean;
}

type SupportedSummaryBlockType =
  | 'paragraph'
  | 'heading'
  | 'quote'
  | 'codeBlock'
  | 'toggleListItem'
  | 'bulletListItem'
  | 'numberedListItem'
  | 'checkListItem';

type ValidatedBlockNoteData = {
  summary_json: PartialBlock[];
  markdown?: string;
};

type DetectedSummary =
  | { format: 'legacy'; data: Summary | SummaryDataResponse | null }
  | { format: 'blocknote'; data: ValidatedBlockNoteData }
  | { format: 'markdown'; data: { markdown: string } };

type ValueValidator = (value: unknown) => boolean;

const summaryBlockTypes: readonly SupportedSummaryBlockType[] = [
  'paragraph',
  'heading',
  'quote',
  'codeBlock',
  'toggleListItem',
  'bulletListItem',
  'numberedListItem',
  'checkListItem',
];

const isString = (value: unknown): value is string => typeof value === 'string';
const isBoolean = (value: unknown): value is boolean => typeof value === 'boolean';
const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

const commonTextProps: Record<string, ValueValidator> = {
  backgroundColor: isString,
  textColor: isString,
  textAlignment: (value) => value === 'left' || value === 'center' || value === 'right' || value === 'justify',
};

const summaryBlockProps: Record<SupportedSummaryBlockType, Record<string, ValueValidator>> = {
  paragraph: commonTextProps,
  heading: {
    ...commonTextProps,
    level: (value) => isNumber(value) && Number.isInteger(value) && value >= 1 && value <= 6,
    isToggleable: isBoolean,
  },
  quote: commonTextProps,
  codeBlock: { language: isString },
  toggleListItem: commonTextProps,
  bulletListItem: commonTextProps,
  numberedListItem: { ...commonTextProps, start: isNumber },
  checkListItem: { ...commonTextProps, checked: isBoolean },
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isSupportedSummaryBlockType(value: unknown): value is SupportedSummaryBlockType {
  return summaryBlockTypes.some((type) => type === value);
}

function isStyleRecord(value: unknown): boolean {
  return isRecord(value) && Object.values(value).every((style) => isString(style) || isBoolean(style));
}

function isStyledText(value: unknown): boolean {
  if (!isRecord(value)) return false;
  return value.type === 'text'
    && isString(value.text)
    && (value.styles === undefined || isStyleRecord(value.styles));
}

function isInlineContent(value: unknown): boolean {
  if (isString(value)) return true;
  if (!Array.isArray(value)) return false;

  return value.every((item) => {
    if (isString(item) || isStyledText(item)) return true;
    if (!isRecord(item) || item.type !== 'link' || !isString(item.href)) return false;
    return isString(item.content) || (
      Array.isArray(item.content) && item.content.every(isStyledText)
    );
  });
}

function hasValidBlockProps(
  type: SupportedSummaryBlockType,
  props: Record<string, unknown>,
): boolean {
  const validators = summaryBlockProps[type];
  return Object.entries(props).every(([key, value]) => validators[key]?.(value) === true);
}

function isPartialSummaryBlock(value: unknown): value is PartialBlock {
  if (!isRecord(value) || !isSupportedSummaryBlockType(value.type)) return false;
  if (value.id !== undefined && !isString(value.id)) return false;
  if (value.props !== undefined && (
    !isRecord(value.props) || !hasValidBlockProps(value.type, value.props)
  )) return false;
  if (value.content !== undefined && !isInlineContent(value.content)) return false;
  if (value.children !== undefined && (
    !Array.isArray(value.children) || !value.children.every(isPartialSummaryBlock)
  )) return false;
  return true;
}

function normalizeSummaryBlock(value: unknown): PartialBlock | null {
  if (!isRecord(value) || !isSupportedSummaryBlockType(value.type)) return null;

  const normalized: Record<string, unknown> = { type: value.type };
  if (value.id !== undefined) {
    if (!isString(value.id)) return null;
    normalized.id = value.id;
  }

  if (value.props !== undefined) {
    if (!isRecord(value.props) || !hasValidBlockProps(value.type, value.props)) return null;
    normalized.props = value.props;
  }

  const content = value.content === undefined && isString(value.text)
    ? [value.text]
    : value.content;
  if (content !== undefined) normalized.content = content;

  if (value.children !== undefined) {
    if (!Array.isArray(value.children)) return null;
    const children: PartialBlock[] = [];
    for (const child of value.children) {
      const normalizedChild = normalizeSummaryBlock(child);
      if (!normalizedChild) return null;
      children.push(normalizedChild);
    }
    normalized.children = children;
  }

  return isPartialSummaryBlock(normalized) ? normalized : null;
}

function parseSummaryBlocks(value: unknown): PartialBlock[] | null {
  if (!Array.isArray(value)) return null;

  const blocks: PartialBlock[] = [];
  for (const block of value) {
    const normalized = normalizeSummaryBlock(block);
    if (!normalized) return null;
    blocks.push(normalized);
  }

  return blocks;
}

// Format detection helper
function detectSummaryFormat(value: unknown): DetectedSummary {
  if (!isRecord(value)) {
    return { format: 'legacy', data: null };
  }

  // Priority 1: validated BlockNote content
  const summaryBlocks = parseSummaryBlocks(value.summary_json);
  if (summaryBlocks !== null) {
    console.log('✅ FORMAT: BLOCKNOTE (summary_json exists)');
    return {
      format: 'blocknote',
      data: {
        summary_json: summaryBlocks,
        markdown: isString(value.markdown) ? value.markdown : undefined,
      },
    };
  }

  // Priority 2: Markdown format
  if (typeof value.markdown === 'string' && value.markdown) {
    console.log('✅ FORMAT: MARKDOWN (will parse to BlockNote)');
    return { format: 'markdown', data: { markdown: value.markdown } };
  }

  // Priority 3: Legacy JSON
  const hasLegacyStructure = Boolean(value.MeetingName) || Object.keys(value).some(key => {
    const section = value[key];
    return isRecord(section) && Boolean(section.title) && Boolean(section.blocks);
  });

  if (hasLegacyStructure) {
    console.log('✅ FORMAT: LEGACY (custom JSON)');
    return { format: 'legacy', data: value as Summary | SummaryDataResponse };
  }

  return { format: 'legacy', data: null };
}

export const BlockNoteSummaryView = forwardRef<BlockNoteSummaryViewRef, BlockNoteSummaryViewProps>(({
  summaryData,
  onSave,
  onSummaryChange,
  status = 'idle',
  error = null,
  onRegenerateSummary,
  meeting,
  onDirtyChange
}, ref) => {
  const { format, data } = useMemo(() => detectSummaryFormat(summaryData), [summaryData]);
  const blockNoteBlocks = format === 'blocknote' ? data.summary_json : undefined;
  const [isDirty, setIsDirty] = useState(false);
  const [currentBlocks, setCurrentBlocks] = useState<Block[]>([]);
  const [isSaving, setIsSaving] = useState(false);
  const isContentLoaded = useRef(false);

  // Create BlockNote editor for markdown parsing
  const editor = useCreateBlockNote({
    initialContent: undefined
  });

  // Parse markdown to blocks when format is markdown
  useEffect(() => {
    if (format === 'markdown' && data?.markdown && editor) {
      const loadMarkdown = async () => {
        try {
          console.log('📝 Parsing markdown to BlockNote blocks...');
          const blocks = await editor.tryParseMarkdownToBlocks(data.markdown);
          editor.replaceBlocks(editor.document, blocks);
          console.log('✅ Markdown parsed successfully');

          // Delay to ensure editor has finished rendering before allowing onChange
          setTimeout(() => {
            isContentLoaded.current = true;
          }, 100);
        } catch (err) {
          console.error('❌ Failed to parse markdown:', err);
        }
      };
      loadMarkdown();
    }
  }, [format, data?.markdown, editor]);

  // Set content loaded flag for blocknote format
  useEffect(() => {
    if (blockNoteBlocks) {
      if (blockNoteBlocks.length > 0) {
        editor.replaceBlocks(editor.document, blockNoteBlocks);
      }
      // Delay to ensure editor has finished rendering
      setTimeout(() => {
        isContentLoaded.current = true;
      }, 100);
    }
  }, [blockNoteBlocks, editor]);

  const handleEditorChange = useCallback((blocks: Block[]) => {
    // Only set dirty flag if content has finished loading
    if (isContentLoaded.current) {
      setCurrentBlocks(blocks);
      setIsDirty(true);
    }
  }, []);

  // Notify parent of dirty state changes
  useEffect(() => {
    if (onDirtyChange) {
      onDirtyChange(isDirty);
    }
  }, [isDirty, onDirtyChange]);

  const handleSave = useCallback(async () => {
    if (!onSave || !isDirty) return;

    setIsSaving(true);
    try {
      console.log('💾 Saving BlockNote content...');

      // Generate markdown from current blocks; preserve BlockNote JSON even if markdown conversion fails.
      const markdownResult = await blocksToMarkdownSafely(editor, currentBlocks, {
        source: 'BlockNoteSummaryView.handleSave',
      });

      const saveData: { markdown?: string; summary_json?: BlockNoteBlock[] } = {
        summary_json: currentBlocks as unknown as BlockNoteBlock[]
      };

      if (markdownResult.markdown !== undefined) {
        saveData.markdown = markdownResult.markdown;
      }

      await onSave(saveData);
      setIsDirty(false);
      console.log('✅ Save successful');
    } catch (error) {
      console.error('❌ Save failed:', error);
      throw error;
    } finally {
      setIsSaving(false);
    }
  }, [onSave, isDirty, currentBlocks, editor]);

  // Expose methods to parent via ref
  useImperativeHandle(ref, () => ({
    saveSummary: handleSave,
    getMarkdown: async () => {
      try {
        console.log('🔍 getMarkdown called, format:', format);
        console.log('🔍 currentBlocks length:', currentBlocks.length);
        console.log('🔍 data:', data);

        // For markdown format - use the main editor
        if (format === 'markdown' && editor) {
          console.log('📝 Using markdown editor, blocks:', editor.document.length);
          const markdownResult = await blocksToMarkdownSafely(editor, editor.document, {
            source: 'BlockNoteSummaryView.getMarkdown.markdown',
            fallbackMarkdown: data?.markdown,
          });
          console.log('📝 Generated markdown length:', markdownResult.markdown?.length || 0);
          return markdownResult.markdown || '';
        }

        // For blocknote format - use currentBlocks state
        if (format === 'blocknote') {
          console.log('📝 BlockNote format, currentBlocks:', currentBlocks.length);
          const blocks = currentBlocks.length > 0
            ? currentBlocks
            : editor.document;

          if (blocks.length > 0 && editor) {
            const markdownResult = await blocksToMarkdownSafely(editor, blocks, {
              source: 'BlockNoteSummaryView.getMarkdown.blocknote',
              fallbackMarkdown: data?.markdown,
            });
            console.log('📝 Generated markdown from blocks, length:', markdownResult.markdown?.length || 0);
            return markdownResult.markdown || '';
          }
          // Fallback: if we have the original data with markdown
          if (data?.markdown) {
            console.log('📝 Using fallback markdown from data');
            return data.markdown;
          }
        }

        // For legacy format - return empty (handled by parent)
        console.warn('⚠️ Cannot generate markdown for legacy format, returning empty');
        return '';
      } catch (err) {
        console.error('❌ Failed to generate markdown:', err);
        return '';
      }
    },
    isDirty
  }), [handleSave, isDirty, editor, format, currentBlocks, data]);

  // Render legacy format
  if (format === 'legacy') {
    console.log('🎨 Rendering LEGACY format');
    return (
      <AISummary
        summary={summaryData as Summary}
        status={status}
        error={error}
        onSummaryChange={onSummaryChange || (() => { })}
        onRegenerateSummary={onRegenerateSummary || (() => { })}
        meeting={meeting}
      />
    );
  }

  // Render BlockNote format (has summary_json)
  if (format === 'blocknote') {
    console.log('🎨 Rendering BLOCKNOTE format (direct)');
    return (
      <div className="flex flex-col w-full">
        <div className="w-full">
          <BlockNoteView
            editor={editor}
            editable={true}
            onChange={() => {
              console.log('📝 Editor blocks changed:', editor.document.length);
              handleEditorChange(editor.document);
            }}
            theme="light"
          />
        </div>
      </div>
    );
  }

  // Render Markdown format (parse and display in BlockNote)
  if (format === 'markdown') {
    console.log('🎨 Rendering MARKDOWN format (parsed to BlockNote)');
    return (
      <div className="flex flex-col w-full">
        <div className="w-full">
          <BlockNoteView
            editor={editor}
            editable={true}
            onChange={() => {
              if (isContentLoaded.current) {
                handleEditorChange(editor.document);
              }
            }}
            theme="light"
          />
        </div>
      </div>
    );
  }

  return null;
});

BlockNoteSummaryView.displayName = 'BlockNoteSummaryView';
