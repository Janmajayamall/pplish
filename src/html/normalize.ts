import { randomUUID } from 'node:crypto';
import type {
  NormalizedEntry,
  NormalizedMessageEntry,
  NormalizedMetadataEntry,
  NormalizedRawEntry,
  NormalizedSession,
  NormalizedToolCallEntry,
  NormalizedToolResultEntry,
  NormalizeSessionInput
} from './types.js';

type JsonObject = Record<string, unknown>;

function isObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asString(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

function textFromContent(content: unknown): string {
  if (typeof content === 'string') {
    return content;
  }

  if (Array.isArray(content)) {
    return content
      .map((block) => {
        if (typeof block === 'string') {
          return block;
        }
        if (isObject(block)) {
          const text = block.text ?? block.content;
          if (typeof text === 'string') {
            return text;
          }
        }
        return '';
      })
      .filter(Boolean)
      .join('\n');
  }

  if (content == null) {
    return '';
  }

  return String(content);
}

function idFrom(record: JsonObject, fallbackPrefix: string): string {
  return asString(record.id) ?? asString(record.uuid) ?? `${fallbackPrefix}-${randomUUID()}`;
}

function parentIdFrom(record: JsonObject): string | null | undefined {
  if ('parentId' in record) {
    return record.parentId === null ? null : asString(record.parentId);
  }
  if ('parentUuid' in record) {
    return record.parentUuid === null ? null : asString(record.parentUuid);
  }
  return undefined;
}

function jsonDisplay(value: unknown): string {
  return JSON.stringify(value, null, 2) ?? String(value);
}

function toolCallText(toolName: string | undefined, toolInput: unknown): string {
  const name = toolName ?? 'Tool call';
  return `${name}\n${jsonDisplay(toolInput)}`;
}

function rawEntry(record: unknown): NormalizedRawEntry {
  return {
    kind: 'raw',
    id: `raw-${randomUUID()}`,
    role: 'raw',
    text: jsonDisplay(record),
    raw: record
  };
}

function piMessageEntry(record: JsonObject): NormalizedMessageEntry | undefined {
  if (record.type !== 'message' || !isObject(record.message)) {
    return undefined;
  }

  return {
    kind: 'message',
    id: idFrom(record, 'pi-message'),
    parentId: parentIdFrom(record),
    timestamp: asString(record.timestamp),
    role: asString(record.message.role) ?? 'unknown',
    text: textFromContent(record.message.content),
    raw: record
  };
}

function claudeSummaryEntry(record: JsonObject): NormalizedMetadataEntry | undefined {
  if (record.type !== 'summary' || typeof record.summary !== 'string') {
    return undefined;
  }

  return {
    kind: 'metadata',
    id: asString(record.leafUuid) ?? `summary-${randomUUID()}`,
    role: 'summary',
    text: record.summary,
    raw: record
  };
}

function claudeMessageEntries(record: JsonObject): NormalizedEntry[] | undefined {
  const type = asString(record.type);
  if (!['user', 'assistant', 'system'].includes(type ?? '') || !isObject(record.message)) {
    return undefined;
  }

  const content = record.message.content;
  const base = {
    parentId: parentIdFrom(record),
    timestamp: asString(record.timestamp),
    raw: record
  };

  if (Array.isArray(content)) {
    const entries: NormalizedEntry[] = [];
    const messageText = textFromContent(content.filter((block) => !isObject(block) || !['tool_use', 'tool_result'].includes(asString(block.type) ?? '')));
    if (messageText !== '') {
      entries.push({
        kind: 'message',
        id: idFrom(record, 'claude-message'),
        ...base,
        role: asString(record.message.role) ?? type ?? 'unknown',
        text: messageText
      });
    }

    content.forEach((block, index) => {
      if (!isObject(block)) {
        return;
      }

      if (block.type === 'tool_use') {
        const toolName = asString(block.name);
        const entry: NormalizedToolCallEntry = {
          kind: 'tool_call',
          id: `${idFrom(record, 'claude-tool-call')}:tool_use:${index}`,
          ...base,
          role: 'tool',
          text: toolCallText(toolName, block.input),
          toolName,
          toolCallId: asString(block.id),
          toolInput: block.input
        };
        entries.push(entry);
      }

      if (block.type === 'tool_result') {
        const entry: NormalizedToolResultEntry = {
          kind: 'tool_result',
          id: `${idFrom(record, 'claude-tool-result')}:tool_result:${index}`,
          ...base,
          role: 'tool',
          toolCallId: asString(block.tool_use_id),
          text: textFromContent(block.content)
        };
        entries.push(entry);
      }
    });

    return entries;
  }

  return [{
    kind: 'message',
    id: idFrom(record, 'claude-message'),
    ...base,
    role: asString(record.message.role) ?? type ?? 'unknown',
    text: textFromContent(content)
  }];
}

export function normalizeSessionRecords(input: NormalizeSessionInput): NormalizedSession {
  const normalized: NormalizedSession = {
    harness: input.harness,
    relativePath: input.relativePath,
    sourcePath: input.sourcePath,
    exportedPath: input.exportedPath,
    htmlFileName: input.htmlFileName,
    entries: []
  };

  for (const record of input.records) {
    if (!isObject(record)) {
      if (input.showRawEvents) {
        normalized.entries.push(rawEntry(record));
      }
      continue;
    }

    if (input.harness === 'pi' && record.type === 'session') {
      normalized.sessionId = asString(record.id);
      normalized.timestamp = asString(record.timestamp);
      normalized.cwd = asString(record.cwd);
      continue;
    }

    const piEntry = input.harness === 'pi' ? piMessageEntry(record) : undefined;
    if (piEntry) {
      normalized.entries.push(piEntry);
      continue;
    }

    const summaryEntry = input.harness === 'claude' ? claudeSummaryEntry(record) : undefined;
    if (summaryEntry) {
      normalized.entries.push(summaryEntry);
      continue;
    }

    const claudeEntries = input.harness === 'claude' ? claudeMessageEntries(record) : undefined;
    if (claudeEntries) {
      normalized.entries.push(...claudeEntries);
      continue;
    }

    if (input.showRawEvents) {
      normalized.entries.push(rawEntry(record));
    }
  }

  return normalized;
}
