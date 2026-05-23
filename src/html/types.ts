export type NormalizedRole = 'user' | 'assistant' | 'system' | 'tool' | 'summary' | 'raw' | string;
export type NormalizedEntryKind = 'message' | 'tool_call' | 'tool_result' | 'metadata' | 'raw';

export interface NormalizeSessionInput {
  harness: string;
  relativePath: string;
  sourcePath?: string;
  exportedPath?: string;
  htmlFileName?: string;
  records: unknown[];
  showRawEvents: boolean;
}

export interface NormalizedEntryBase {
  kind: NormalizedEntryKind;
  id: string;
  parentId?: string | null;
  timestamp?: string;
  role: NormalizedRole;
  text: string;
  raw?: unknown;
}

export interface NormalizedMessageEntry extends NormalizedEntryBase {
  kind: 'message';
  role: 'user' | 'assistant' | 'system' | string;
  text: string;
}

export interface NormalizedToolCallEntry extends NormalizedEntryBase {
  kind: 'tool_call';
  role: 'tool';
  toolName?: string;
  toolCallId?: string;
  toolInput?: unknown;
}

export interface NormalizedToolResultEntry extends NormalizedEntryBase {
  kind: 'tool_result';
  role: 'tool';
  toolCallId?: string;
  text: string;
}

export interface NormalizedMetadataEntry extends NormalizedEntryBase {
  kind: 'metadata';
  role: 'summary' | string;
  text: string;
}

export interface NormalizedRawEntry extends NormalizedEntryBase {
  kind: 'raw';
  role: 'raw';
  raw: unknown;
}

export type NormalizedEntry =
  | NormalizedMessageEntry
  | NormalizedToolCallEntry
  | NormalizedToolResultEntry
  | NormalizedMetadataEntry
  | NormalizedRawEntry;

export interface NormalizedSession {
  harness: string;
  relativePath: string;
  sourcePath?: string;
  exportedPath?: string;
  htmlFileName?: string;
  sessionId?: string;
  timestamp?: string;
  cwd?: string;
  entries: NormalizedEntry[];
}
