# HTML Session Export Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add optional HTML rendering for approved main-agent session exports with a styled flat `exports/html` output and grouped index.

**Architecture:** Keep the existing raw export pipeline as the source of truth, then add an HTML phase that renders only approved exported JSONL files. Add focused HTML modules for JSONL parsing, normalization, rendering, filenames, and index generation, with exporter integration controlled by config and CLI overrides.

**Tech Stack:** TypeScript ESM, Node `fs/path/crypto`, Commander, Zod, Vitest.

---

## File Structure

- Modify `src/types.ts`: add `HtmlExportConfig` and extend `PplishConfig.export`.
- Modify `src/config.ts`: parse/default `export.html`, emit starter config with HTML settings.
- Modify `src/index.ts`: add `--html` and `--no-html` CLI flags and summary output.
- Create `src/html/types.ts`: normalized renderer types shared across HTML modules.
- Create `src/html/jsonl.ts`: read JSONL files safely into JSON records.
- Create `src/html/filename.ts`: stable flat HTML filename generation and subagent path filtering.
- Create `src/html/normalize.ts`: Pi direct and Claude best-effort normalization into shared model.
- Create `src/html/render.ts`: standalone session HTML and index HTML string renderers.
- Create `src/html/export.ts`: orchestrate rendering approved exports, pruning stale HTML when configured.
- Modify `src/exporter.ts`: extend `ExportOptions`/`ExportResult`, collect approved files, and invoke HTML export phase when enabled.
- Modify `README.md`: document config and CLI usage.
- Add `tests/html-normalize.test.ts`: normalizer and raw-event behavior.
- Add `tests/html-render.test.ts`: filename, session HTML, index HTML rendering.
- Modify `tests/config.test.ts`, `tests/cli.test.ts`, `tests/exporter.test.ts`: integration coverage.

## Task 1: Add HTML config and type surface

**Files:**
- Modify: `src/types.ts`
- Modify: `src/config.ts`
- Test: `tests/config.test.ts`

- [ ] **Step 1: Write failing config tests**

Add these assertions to `tests/config.test.ts`.

In `loads defaults and validates minimal config`, change the `expect(config.export).toEqual(...)` block to:

```ts
expect(config.export).toEqual({
  layout: 'preserve-relative-paths',
  pruneStale: false,
  keepPreviousOnScanFailure: true,
  logVerbosity: 'minimal',
  html: {
    enabled: false,
    showRawEvents: false,
    subagentDirectoryNames: {
      claude: ['subagents'],
      pi: []
    }
  }
});
```

In `starter config contains required harness structure and trailing newline`, after `const parsed = JSON.parse(configJson);`, add:

```ts
expect(parsed.export.html).toEqual({
  enabled: false,
  showRawEvents: false,
  subagentDirectoryNames: {
    claude: ['subagents'],
    pi: []
  }
});
```

Add this new test near the other config validation tests:

```ts
it('loads custom html export config', async () => {
  const dir = makeTempDir();
  const configPath = join(dir, 'config.json');
  writeFileSync(
    configPath,
    JSON.stringify({
      harnesses: { pi: { allowedList: [dir] } },
      export: {
        html: {
          enabled: true,
          showRawEvents: true,
          subagentDirectoryNames: {
            claude: ['subagents', 'workers'],
            customHarness: ['nested-agents']
          }
        }
      }
    })
  );

  const config = await loadConfig(configPath);

  expect(config.export.html).toEqual({
    enabled: true,
    showRawEvents: true,
    subagentDirectoryNames: {
      claude: ['subagents', 'workers'],
      pi: [],
      customHarness: ['nested-agents']
    }
  });
});
```

- [ ] **Step 2: Run config tests and verify they fail**

Run:

```bash
npm test -- tests/config.test.ts
```

Expected: failures showing `export.html` is missing or unrecognized.

- [ ] **Step 3: Extend types**

In `src/types.ts`, add this interface above `PplishConfig`:

```ts
export interface HtmlExportConfig {
  enabled: boolean;
  showRawEvents: boolean;
  subagentDirectoryNames: Record<HarnessName, string[]>;
}
```

Change `PplishConfig.export` to include:

```ts
html: HtmlExportConfig;
```

- [ ] **Step 4: Extend config schema and starter config**

In `src/config.ts`, add this constant after `const nonEmptyString = z.string().min(1);`:

```ts
const defaultHtmlSubagentDirectoryNames = {
  claude: ['subagents'],
  pi: []
} as const;
```

Replace the `export: z.object({ ... }).default({})` part of `rawConfigSchema` with:

```ts
export: z.object({
  layout: z.enum(['preserve-relative-paths', 'flatten']).default('preserve-relative-paths'),
  pruneStale: z.boolean().default(false),
  keepPreviousOnScanFailure: z.boolean().default(true),
  logVerbosity: z.enum(['minimal', 'detailed']).default('minimal'),
  html: z.object({
    enabled: z.boolean().default(false),
    showRawEvents: z.boolean().default(false),
    subagentDirectoryNames: z.record(z.array(nonEmptyString)).default({})
  }).default({})
}).default({}),
```

In `starterConfigJson()`, add `html` inside `export`:

```ts
html: {
  enabled: false,
  showRawEvents: false,
  subagentDirectoryNames: { claude: ['subagents'], pi: [] }
}
```

In `loadConfig`, before `return {`, add:

```ts
const html = {
  ...parsed.export.html,
  subagentDirectoryNames: {
    ...defaultHtmlSubagentDirectoryNames,
    ...parsed.export.html.subagentDirectoryNames
  }
};
```

Then change the returned `export` value to:

```ts
export: {
  ...parsed.export,
  html
},
```

Keep the existing `harnesses` normalization below it.

- [ ] **Step 5: Run config tests and full tests**

Run:

```bash
npm test -- tests/config.test.ts
npm test
```

Expected: all tests pass.

- [ ] **Step 6: Commit**

```bash
git add src/types.ts src/config.ts tests/config.test.ts
git commit -m "feat: add html export config"
```

## Task 2: Add CLI HTML override flags

**Files:**
- Modify: `src/exporter.ts`
- Modify: `src/index.ts`
- Test: `tests/cli.test.ts`

- [ ] **Step 1: Write failing CLI flag test**

Add this test after `export loads config and uses the injected scanner factory` in `tests/cli.test.ts`:

```ts
it('export accepts --html and --no-html override flags', async () => {
  const sourceRoot = makeTempDir();
  const exportDir = join(makeTempDir(), 'exports');
  const configPath = join(makeTempDir(), 'config.json');
  writeFileSync(join(sourceRoot, 'session.jsonl'), '{"type":"session","id":"s1"}\n', 'utf8');
  writeFileSync(
    configPath,
    JSON.stringify({ exportDir, harnesses: { pi: { allowedList: [sourceRoot], patterns: ['**/*.jsonl'] } } }),
    'utf8'
  );
  const scanFile = vi.fn<Scanner['scanFile']>().mockResolvedValue({ status: 'clean', scanner: 'test-scanner' });
  const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);

  await createCli({ scannerFactory: () => ({ scanFile }) }).parseAsync(['node', 'pplish', 'export', '--config', configPath, '--html']);
  await createCli({ scannerFactory: () => ({ scanFile }) }).parseAsync(['node', 'pplish', 'export', '--config', configPath, '--no-html']);

  expect(log).toHaveBeenCalledWith(expect.stringContaining('discovered=1'));
});
```

- [ ] **Step 2: Run CLI tests and verify they fail**

Run:

```bash
npm test -- tests/cli.test.ts
```

Expected: Commander reports unknown option `--html` or `--no-html`.

- [ ] **Step 3: Extend export options and result type**

In `src/exporter.ts`, replace `ExportOptions` with:

```ts
export interface ExportOptions {
  force: boolean;
  progress?: ProgressReporter;
  htmlEnabled?: boolean;
}
```

Extend `ExportResult` with optional HTML fields so CLI summary code can compile before the HTML phase exists:

```ts
export interface ExportResult {
  discovered: number;
  scanned: number;
  copied: number;
  skipped: number;
  logPath?: string;
  htmlGenerated?: number;
  htmlSkipped?: number;
  htmlIndexPath?: string;
}
```

- [ ] **Step 4: Add CLI flags and pass override through**

In `src/index.ts`, replace `interface ConfigOptions` with:

```ts
interface ConfigOptions {
  config: string;
  force: boolean;
  html?: boolean;
}
```

In the export command chain, add options before `.action`:

```ts
.option('--html', 'generate HTML session exports for this run')
.option('--no-html', 'disable HTML session exports for this run')
```

Change the `exportSessions` call to:

```ts
const result = await exportSessions(config, scanner, {
  force: options.force,
  progress: createTTYProgressReporter(),
  htmlEnabled: options.html
});
```

Change summary construction to:

```ts
const logSuffix = result.logPath ? ` skipLog=${result.logPath}` : '';
const htmlSuffix = result.htmlIndexPath
  ? ` htmlGenerated=${result.htmlGenerated ?? 0} htmlSkipped=${result.htmlSkipped ?? 0} htmlIndex=${result.htmlIndexPath}`
  : '';
console.log(
  `discovered=${result.discovered} scanned=${result.scanned} copied=${result.copied} skipped=${result.skipped}${htmlSuffix}${logSuffix}`
);
```

- [ ] **Step 5: Run CLI tests and full tests**

Run:

```bash
npm test -- tests/cli.test.ts
npm test
```

Expected: all tests pass. The `--html` flag is accepted but does not produce HTML until Task 6.

- [ ] **Step 6: Commit**

```bash
git add src/index.ts src/exporter.ts tests/cli.test.ts
git commit -m "feat: add html export cli flags"
```

## Task 3: Build HTML helpers and normalizers

**Files:**
- Create: `src/html/types.ts`
- Create: `src/html/jsonl.ts`
- Create: `src/html/filename.ts`
- Create: `src/html/normalize.ts`
- Test: `tests/html-normalize.test.ts`

- [ ] **Step 1: Write failing normalizer tests**

Create `tests/html-normalize.test.ts` with:

```ts
import { describe, expect, it } from 'vitest';
import { flatHtmlFileName, isSubagentRelativePath } from '../src/html/filename.js';
import { normalizeSessionRecords } from '../src/html/normalize.js';

const piRecords = [
  { type: 'session', version: 3, id: 'pi-session', timestamp: '2026-05-22T20:43:39.951Z', cwd: '/repo' },
  { type: 'message', id: 'u1', parentId: null, timestamp: '2026-05-22T20:44:00.000Z', message: { role: 'user', content: 'hello' } },
  { type: 'message', id: 'a1', parentId: 'u1', timestamp: '2026-05-22T20:44:01.000Z', message: { role: 'assistant', content: 'hi' } }
];

describe('html normalization', () => {
  it('normalizes pi records into session metadata and entries', () => {
    const normalized = normalizeSessionRecords({ harness: 'pi', relativePath: 'session.jsonl', records: piRecords, showRawEvents: false });

    expect(normalized.harness).toBe('pi');
    expect(normalized.sessionId).toBe('pi-session');
    expect(normalized.timestamp).toBe('2026-05-22T20:43:39.951Z');
    expect(normalized.entries.map((entry) => entry.role)).toEqual(['user', 'assistant']);
    expect(normalized.entries[0]).toMatchObject({ id: 'u1', parentId: null, text: 'hello' });
  });

  it('maps claude message and tool records best-effort', () => {
    const records = [
      { type: 'summary', summary: 'short summary', leafUuid: 'leaf' },
      { type: 'user', uuid: 'c1', parentUuid: null, timestamp: '2026-05-22T00:00:00.000Z', message: { role: 'user', content: 'Inspect files' } },
      { type: 'assistant', uuid: 'c2', parentUuid: 'c1', message: { role: 'assistant', content: [{ type: 'tool_use', id: 'tool-1', name: 'Read', input: { file_path: 'README.md' } }] } },
      { type: 'user', uuid: 'c3', parentUuid: 'c2', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'tool-1', content: 'contents' }] } }
    ];

    const normalized = normalizeSessionRecords({ harness: 'claude', relativePath: 'project/session.jsonl', records, showRawEvents: false });

    expect(normalized.entries).toEqual([
      expect.objectContaining({ kind: 'metadata', role: 'summary', text: 'short summary' }),
      expect.objectContaining({ kind: 'message', role: 'user', text: 'Inspect files' }),
      expect.objectContaining({ kind: 'tool_call', role: 'tool', toolName: 'Read', toolCallId: 'tool-1' }),
      expect.objectContaining({ kind: 'tool_result', role: 'tool', toolCallId: 'tool-1', text: 'contents' })
    ]);
  });

  it('hides raw records by default and includes them when configured', () => {
    const records = [{ type: 'unmodeled', value: 42 }];

    expect(normalizeSessionRecords({ harness: 'claude', relativePath: 'x.jsonl', records, showRawEvents: false }).entries).toEqual([]);
    expect(normalizeSessionRecords({ harness: 'claude', relativePath: 'x.jsonl', records, showRawEvents: true }).entries).toEqual([
      expect.objectContaining({ kind: 'raw', role: 'raw', raw: { type: 'unmodeled', value: 42 } })
    ]);
  });

  it('detects configured subagent directory path segments', () => {
    expect(isSubagentRelativePath('project/subagents/session.jsonl', ['subagents'])).toBe(true);
    expect(isSubagentRelativePath('project/not-subagents/session.jsonl', ['subagents'])).toBe(false);
  });

  it('creates stable flat collision-safe html filenames', () => {
    expect(flatHtmlFileName('pi', 'foo/session.jsonl')).toMatch(/^pi-foo-session-[a-f0-9]{8}\.html$/);
    expect(flatHtmlFileName('pi', 'a/session.jsonl')).not.toBe(flatHtmlFileName('pi', 'b/session.jsonl'));
  });
});
```

- [ ] **Step 2: Run normalizer tests and verify they fail**

Run:

```bash
npm test -- tests/html-normalize.test.ts
```

Expected: module-not-found errors for `src/html/*`.

- [ ] **Step 3: Create normalized types**

Create `src/html/types.ts`:

```ts
export type NormalizedEntryKind = 'message' | 'tool_call' | 'tool_result' | 'metadata' | 'raw';
export type NormalizedRole = 'user' | 'assistant' | 'system' | 'tool' | 'summary' | 'metadata' | 'raw';

export interface NormalizedEntry {
  id: string;
  parentId: string | null;
  timestamp?: string;
  kind: NormalizedEntryKind;
  role: NormalizedRole;
  text: string;
  toolCallId?: string;
  toolName?: string;
  toolInput?: unknown;
  raw?: unknown;
}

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

export interface NormalizeInput {
  harness: string;
  relativePath: string;
  records: unknown[];
  showRawEvents: boolean;
  sourcePath?: string;
  exportedPath?: string;
  htmlFileName?: string;
}
```

- [ ] **Step 4: Create JSONL reader**

Create `src/html/jsonl.ts`:

```ts
import { promises as fs } from 'node:fs';

export async function readJsonlRecords(filePath: string): Promise<unknown[]> {
  const text = await fs.readFile(filePath, 'utf8');
  const records: unknown[] = [];
  const lines = text.split(/\r?\n/);

  for (const [index, line] of lines.entries()) {
    if (line.trim() === '') {
      continue;
    }

    try {
      records.push(JSON.parse(line));
    } catch (error) {
      throw new Error(`Invalid JSONL at ${filePath}:${index + 1}: ${(error as Error).message}`);
    }
  }

  return records;
}
```

- [ ] **Step 5: Create filename helpers**

Create `src/html/filename.ts`:

```ts
import { createHash } from 'node:crypto';
import path from 'node:path';

function sanitizeSegment(value: string): string {
  return value
    .replace(/\.[^.\/\\]+$/, '')
    .replace(/[^A-Za-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase();
}

export function flatHtmlFileName(harness: string, relativePath: string): string {
  const base = sanitizeSegment(`${harness}-${relativePath.split(/[\\/]+/).join('-')}`) || 'session';
  const hash = createHash('sha256').update(`${harness}\0${relativePath}`).digest('hex').slice(0, 8);
  return `${base}-${hash}.html`;
}

export function isSubagentRelativePath(relativePath: string, directoryNames: string[]): boolean {
  const blocked = new Set(directoryNames);
  return relativePath.split(/[\\/]+/).some((segment) => blocked.has(segment));
}

export function htmlOutputPath(exportDir: string, htmlFileName: string): string {
  return path.join(exportDir, 'html', htmlFileName);
}
```

- [ ] **Step 6: Create normalizer**

Create `src/html/normalize.ts`:

```ts
import type { NormalizedEntry, NormalizedRole, NormalizedSession, NormalizeInput } from './types.js';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function stringValue(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

function jsonText(value: unknown): string {
  if (typeof value === 'string') {
    return value;
  }
  return JSON.stringify(value, null, 2);
}

function contentText(content: unknown): string {
  if (typeof content === 'string') {
    return content;
  }
  if (Array.isArray(content)) {
    return content
      .map((block) => {
        if (!isRecord(block)) return jsonText(block);
        if (typeof block.text === 'string') return block.text;
        if (typeof block.content === 'string') return block.content;
        return jsonText(block);
      })
      .join('\n')
      .trim();
  }
  if (content === undefined || content === null) {
    return '';
  }
  return jsonText(content);
}

function roleValue(value: unknown): NormalizedRole {
  return value === 'user' || value === 'assistant' || value === 'system' || value === 'tool'
    ? value
    : 'metadata';
}

function normalizePiRecord(record: Record<string, unknown>): NormalizedEntry | undefined {
  if (record.type !== 'message') {
    return undefined;
  }
  const message = isRecord(record.message) ? record.message : {};
  const role = roleValue(message.role);
  const content = message.content;
  return {
    id: stringValue(record.id) ?? crypto.randomUUID(),
    parentId: stringValue(record.parentId) ?? null,
    timestamp: stringValue(record.timestamp),
    kind: role === 'tool' ? 'tool_result' : 'message',
    role,
    text: contentText(content),
    raw: record
  };
}

function normalizeClaudeRecord(record: Record<string, unknown>): NormalizedEntry[] {
  if (typeof record.summary === 'string') {
    return [{
      id: stringValue(record.uuid) ?? stringValue(record.leafUuid) ?? crypto.randomUUID(),
      parentId: stringValue(record.parentUuid) ?? null,
      timestamp: stringValue(record.timestamp),
      kind: 'metadata',
      role: 'summary',
      text: record.summary,
      raw: record
    }];
  }

  const message = isRecord(record.message) ? record.message : record;
  const role = roleValue(message.role ?? record.type);
  const content = message.content;

  if (Array.isArray(content)) {
    const entries: NormalizedEntry[] = [];
    for (const block of content) {
      if (!isRecord(block)) continue;
      if (block.type === 'tool_use') {
        entries.push({
          id: stringValue(block.id) ?? crypto.randomUUID(),
          parentId: stringValue(record.parentUuid) ?? null,
          timestamp: stringValue(record.timestamp),
          kind: 'tool_call',
          role: 'tool',
          text: `${stringValue(block.name) ?? 'tool'} ${jsonText(block.input ?? {})}`,
          toolCallId: stringValue(block.id),
          toolName: stringValue(block.name),
          toolInput: block.input,
          raw: record
        });
      } else if (block.type === 'tool_result') {
        entries.push({
          id: crypto.randomUUID(),
          parentId: stringValue(record.parentUuid) ?? null,
          timestamp: stringValue(record.timestamp),
          kind: 'tool_result',
          role: 'tool',
          text: contentText(block.content),
          toolCallId: stringValue(block.tool_use_id),
          raw: record
        });
      } else if (typeof block.text === 'string') {
        entries.push({
          id: stringValue(record.uuid) ?? crypto.randomUUID(),
          parentId: stringValue(record.parentUuid) ?? null,
          timestamp: stringValue(record.timestamp),
          kind: 'message',
          role,
          text: block.text,
          raw: record
        });
      }
    }
    if (entries.length > 0) return entries;
  }

  if (role === 'user' || role === 'assistant' || role === 'system') {
    return [{
      id: stringValue(record.uuid) ?? crypto.randomUUID(),
      parentId: stringValue(record.parentUuid) ?? null,
      timestamp: stringValue(record.timestamp),
      kind: 'message',
      role,
      text: contentText(content),
      raw: record
    }];
  }

  return [];
}

export function normalizeSessionRecords(input: NormalizeInput): NormalizedSession {
  let sessionId: string | undefined;
  let timestamp: string | undefined;
  let cwd: string | undefined;
  const entries: NormalizedEntry[] = [];

  for (const record of input.records) {
    if (!isRecord(record)) {
      if (input.showRawEvents) {
        entries.push({ id: crypto.randomUUID(), parentId: null, kind: 'raw', role: 'raw', text: jsonText(record), raw: record });
      }
      continue;
    }

    if (record.type === 'session') {
      sessionId = stringValue(record.id) ?? sessionId;
      timestamp = stringValue(record.timestamp) ?? timestamp;
      cwd = stringValue(record.cwd) ?? cwd;
      continue;
    }

    const normalized = input.harness === 'pi' ? normalizePiRecord(record) : undefined;
    const normalizedMany = normalized ? [normalized] : normalizeClaudeRecord(record);

    if (normalizedMany.length > 0) {
      entries.push(...normalizedMany);
    } else if (input.showRawEvents) {
      entries.push({ id: crypto.randomUUID(), parentId: null, kind: 'raw', role: 'raw', text: jsonText(record), raw: record });
    }
  }

  return {
    harness: input.harness,
    relativePath: input.relativePath,
    sourcePath: input.sourcePath,
    exportedPath: input.exportedPath,
    htmlFileName: input.htmlFileName,
    sessionId,
    timestamp,
    cwd,
    entries
  };
}
```

- [ ] **Step 7: Run tests**

Run:

```bash
npm test -- tests/html-normalize.test.ts
npm test
```

Expected: all tests pass. If TypeScript complains about `crypto.randomUUID`, add `import { randomUUID } from 'node:crypto';` and replace `crypto.randomUUID()` with `randomUUID()`.

- [ ] **Step 8: Commit**

```bash
git add src/html/types.ts src/html/jsonl.ts src/html/filename.ts src/html/normalize.ts tests/html-normalize.test.ts
git commit -m "feat: normalize sessions for html export"
```

## Task 4: Render session and index HTML

**Files:**
- Create: `src/html/render.ts`
- Test: `tests/html-render.test.ts`

- [ ] **Step 1: Write failing render tests**

Create `tests/html-render.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { renderIndexHtml, renderSessionHtml } from '../src/html/render.js';
import type { NormalizedSession } from '../src/html/types.js';

const session: NormalizedSession = {
  harness: 'pi',
  relativePath: 'session.jsonl',
  exportedPath: 'pi/session.jsonl',
  htmlFileName: 'pi-session-12345678.html',
  sessionId: 's1',
  timestamp: '2026-05-22T00:00:00.000Z',
  entries: [
    { id: 'u1', parentId: null, kind: 'message', role: 'user', text: 'Hello **world**' },
    { id: 'a1', parentId: 'u1', kind: 'message', role: 'assistant', text: '<script>alert(1)</script>' },
    { id: 't1', parentId: 'a1', kind: 'tool_call', role: 'tool', text: 'Read README', toolName: 'read', toolCallId: 'tool-1' }
  ]
};

describe('html rendering', () => {
  it('renders standalone session html with escaped content and embedded data', () => {
    const html = renderSessionHtml(session);

    expect(html).toContain('<!DOCTYPE html>');
    expect(html).toContain('Session Export');
    expect(html).toContain('Hello **world**');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).toContain('data-session-json=');
    expect(html).toContain('read');
  });

  it('renders an index grouped by harness with links to session files', () => {
    const html = renderIndexHtml([
      session,
      { ...session, harness: 'claude', relativePath: 'project/a.jsonl', htmlFileName: 'claude-project-a-abcdef12.html' }
    ]);

    expect(html).toContain('HTML Session Exports');
    expect(html).toContain('<h2>claude</h2>');
    expect(html).toContain('<h2>pi</h2>');
    expect(html).toContain('href="claude-project-a-abcdef12.html"');
    expect(html.indexOf('<h2>claude</h2>')).toBeLessThan(html.indexOf('<h2>pi</h2>'));
  });
});
```

- [ ] **Step 2: Run render tests and verify they fail**

Run:

```bash
npm test -- tests/html-render.test.ts
```

Expected: module-not-found for `src/html/render.ts`.

- [ ] **Step 3: Implement render module**

Create `src/html/render.ts`:

```ts
import type { NormalizedEntry, NormalizedSession } from './types.js';

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  })[char]!);
}

function sessionDataAttribute(session: NormalizedSession): string {
  return escapeHtml(JSON.stringify(session));
}

function entryClass(entry: NormalizedEntry): string {
  return `entry entry-${entry.kind} role-${entry.role}`;
}

function renderEntry(entry: NormalizedEntry): string {
  const title = entry.toolName ? `${entry.role} · ${entry.toolName}` : entry.role;
  const meta = [entry.timestamp, entry.toolCallId].filter(Boolean).join(' · ');
  return `
    <article class="${escapeHtml(entryClass(entry))}" id="entry-${escapeHtml(entry.id)}">
      <header><span class="role">${escapeHtml(title)}</span>${meta ? `<span class="meta">${escapeHtml(meta)}</span>` : ''}</header>
      <pre>${escapeHtml(entry.text)}</pre>
    </article>`;
}

function baseStyles(): string {
  return `
    :root { --accent:#5a8080; --border:#547da7; --muted:#6c6c6c; --dim:#767676; --text:#1f2328; --body-bg:#f8f8f8; --container-bg:#ffffff; --info-bg:#fffae6; --user-bg:#e8e8e8; --tool-bg:#e8f0e8; }
    * { box-sizing: border-box; }
    body { margin:0; font-family: ui-monospace, 'Cascadia Code', 'Source Code Pro', Menlo, Consolas, monospace; font-size:12px; line-height:18px; color:var(--text); background:var(--body-bg); }
    a { color:var(--border); text-decoration:none; }
    a:hover { text-decoration:underline; }
    #app { display:flex; min-height:100vh; }
    aside { width:360px; flex:0 0 360px; height:100vh; overflow:auto; position:sticky; top:0; background:var(--container-bg); border-right:1px solid var(--dim); padding:18px; }
    main { flex:1; padding:18px 28px; max-width:1100px; }
    h1, h2, h3 { color:var(--accent); font-size:14px; margin:0 0 18px; }
    .meta, .path { color:var(--muted); }
    .session-card, .entry { background:var(--container-bg); border:1px solid var(--border); margin-bottom:18px; padding:12px; }
    .entry header { display:flex; justify-content:space-between; gap:12px; margin-bottom:9px; color:var(--accent); }
    .entry pre { white-space:pre-wrap; margin:0; font:inherit; }
    .role-user { background:var(--user-bg); }
    .entry-tool_call, .entry-tool_result { background:var(--tool-bg); }
    .entry-raw { border-style:dashed; color:var(--muted); }
    .tree-link { display:block; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; margin:0 0 6px; }
    .index-group { margin-bottom:28px; }
    table { width:100%; border-collapse:collapse; background:var(--container-bg); }
    th, td { text-align:left; border:1px solid var(--border); padding:8px; vertical-align:top; }
    th { color:var(--accent); background:var(--info-bg); }
  `;
}

export function renderSessionHtml(session: NormalizedSession): string {
  const entries = session.entries.map(renderEntry).join('\n');
  const tree = session.entries.map((entry) => `<a class="tree-link" href="#entry-${escapeHtml(entry.id)}">${escapeHtml(entry.role)}: ${escapeHtml(entry.text.slice(0, 80))}</a>`).join('\n');
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Session Export - ${escapeHtml(session.relativePath)}</title>
  <style>${baseStyles()}</style>
</head>
<body data-session-json="${sessionDataAttribute(session)}">
  <div id="app">
    <aside>
      <h1>Session Export</h1>
      <p class="path">${escapeHtml(session.harness)} / ${escapeHtml(session.relativePath)}</p>
      ${session.sessionId ? `<p class="meta">id: ${escapeHtml(session.sessionId)}</p>` : ''}
      ${session.timestamp ? `<p class="meta">${escapeHtml(session.timestamp)}</p>` : ''}
      <hr>
      ${tree}
    </aside>
    <main>
      <section class="session-card">
        <h2>${escapeHtml(session.relativePath)}</h2>
        <p class="meta">Harness: ${escapeHtml(session.harness)}</p>
        ${session.exportedPath ? `<p class="meta">Raw export: ${escapeHtml(session.exportedPath)}</p>` : ''}
      </section>
      ${entries}
    </main>
  </div>
</body>
</html>\n`;
}

export function renderIndexHtml(sessions: NormalizedSession[]): string {
  const sorted = [...sessions].sort((a, b) => a.harness.localeCompare(b.harness) || a.relativePath.localeCompare(b.relativePath));
  const groups = new Map<string, NormalizedSession[]>();
  for (const session of sorted) {
    groups.set(session.harness, [...(groups.get(session.harness) ?? []), session]);
  }

  const groupHtml = [...groups.entries()].map(([harness, harnessSessions]) => `
    <section class="index-group">
      <h2>${escapeHtml(harness)}</h2>
      <table>
        <thead><tr><th>Session</th><th>Raw export</th><th>Timestamp</th></tr></thead>
        <tbody>
          ${harnessSessions.map((session) => `<tr><td><a href="${escapeHtml(session.htmlFileName ?? '#')}">${escapeHtml(session.relativePath)}</a></td><td>${escapeHtml(session.exportedPath ?? '')}</td><td>${escapeHtml(session.timestamp ?? '')}</td></tr>`).join('\n')}
        </tbody>
      </table>
    </section>`).join('\n');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>HTML Session Exports</title>
  <style>${baseStyles()}</style>
</head>
<body>
  <main>
    <h1>HTML Session Exports</h1>
    ${groupHtml || '<p class="meta">No sessions rendered.</p>'}
  </main>
</body>
</html>\n`;
}
```

- [ ] **Step 4: Run render tests and full tests**

Run:

```bash
npm test -- tests/html-render.test.ts
npm test
```

Expected: all tests pass.

- [ ] **Step 5: Commit**

```bash
git add src/html/render.ts tests/html-render.test.ts
git commit -m "feat: render session html and index"
```

## Task 5: Implement HTML export orchestration

**Files:**
- Create: `src/html/export.ts`
- Test: `tests/html-render.test.ts`

- [ ] **Step 1: Add failing orchestration tests**

Append to `tests/html-render.test.ts`:

```ts
import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach } from 'vitest';
import { renderHtmlExports } from '../src/html/export.js';

const tempDirs: string[] = [];
function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'pplish-html-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('html export orchestration', () => {
  it('renders approved exports and skips configured subagent paths', async () => {
    const exportDir = makeTempDir();
    await mkdir(join(exportDir, 'pi'), { recursive: true });
    await mkdir(join(exportDir, 'claude', 'project', 'subagents'), { recursive: true });
    writeFileSync(join(exportDir, 'pi', 'session.jsonl'), '{"type":"session","id":"s1"}\n{"type":"message","id":"u1","message":{"role":"user","content":"hello"}}\n');
    writeFileSync(join(exportDir, 'claude', 'project', 'subagents', 'worker.jsonl'), '{"type":"user","message":{"role":"user","content":"hidden"}}\n');

    const result = await renderHtmlExports({
      exportDir,
      showRawEvents: false,
      pruneStale: false,
      subagentDirectoryNames: { claude: ['subagents'], pi: [] },
      files: [
        { harness: 'pi', relativePath: 'session.jsonl', exportedPath: 'pi/session.jsonl', sourcePath: '/src/pi/session.jsonl' },
        { harness: 'claude', relativePath: 'project/subagents/worker.jsonl', exportedPath: 'claude/project/subagents/worker.jsonl', sourcePath: '/src/claude/worker.jsonl' }
      ]
    });

    expect(result.generated).toBe(1);
    expect(result.skipped).toBe(1);
    expect(existsSync(result.indexPath)).toBe(true);
    const index = readFileSync(result.indexPath, 'utf8');
    expect(index).toContain('session.jsonl');
    expect(index).not.toContain('worker.jsonl');
  });
});
```

- [ ] **Step 2: Run tests and verify failure**

Run:

```bash
npm test -- tests/html-render.test.ts
```

Expected: module-not-found for `src/html/export.ts`.

- [ ] **Step 3: Implement orchestration module**

Create `src/html/export.ts`:

```ts
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { ensureDir } from '../paths.js';
import { flatHtmlFileName, htmlOutputPath, isSubagentRelativePath } from './filename.js';
import { readJsonlRecords } from './jsonl.js';
import { normalizeSessionRecords } from './normalize.js';
import { renderIndexHtml, renderSessionHtml } from './render.js';
import type { NormalizedSession } from './types.js';

export interface HtmlExportFile {
  harness: string;
  relativePath: string;
  exportedPath: string;
  sourcePath: string;
}

export interface HtmlExportInput {
  exportDir: string;
  showRawEvents: boolean;
  pruneStale: boolean;
  subagentDirectoryNames: Record<string, string[]>;
  files: HtmlExportFile[];
}

export interface HtmlExportResult {
  generated: number;
  skipped: number;
  indexPath: string;
  warnings: string[];
}

export async function renderHtmlExports(input: HtmlExportInput): Promise<HtmlExportResult> {
  const htmlDir = path.join(input.exportDir, 'html');
  await ensureDir(htmlDir);
  const sessions: NormalizedSession[] = [];
  const warnings: string[] = [];
  let generated = 0;
  let skipped = 0;

  for (const file of input.files) {
    const subagentNames = input.subagentDirectoryNames[file.harness] ?? [];
    if (isSubagentRelativePath(file.relativePath, subagentNames)) {
      skipped += 1;
      continue;
    }

    const htmlFileName = flatHtmlFileName(file.harness, file.relativePath);
    const exportedAbsolutePath = path.join(input.exportDir, file.exportedPath);

    try {
      const records = await readJsonlRecords(exportedAbsolutePath);
      const session = normalizeSessionRecords({
        harness: file.harness,
        relativePath: file.relativePath,
        records,
        showRawEvents: input.showRawEvents,
        sourcePath: file.sourcePath,
        exportedPath: file.exportedPath,
        htmlFileName
      });
      await fs.writeFile(htmlOutputPath(input.exportDir, htmlFileName), renderSessionHtml(session), 'utf8');
      sessions.push(session);
      generated += 1;
    } catch (error) {
      skipped += 1;
      warnings.push(`${file.harness}/${file.relativePath}: ${(error as Error).message}`);
    }
  }

  if (input.pruneStale) {
    const keep = new Set(['index.html', ...sessions.map((session) => session.htmlFileName).filter((name): name is string => Boolean(name))]);
    const entries = await fs.readdir(htmlDir).catch(() => []);
    await Promise.all(entries.filter((entry) => entry.endsWith('.html') && !keep.has(entry)).map((entry) => fs.rm(path.join(htmlDir, entry), { force: true })));
  }

  const indexPath = path.join(htmlDir, 'index.html');
  await fs.writeFile(indexPath, renderIndexHtml(sessions), 'utf8');

  return { generated, skipped, indexPath, warnings };
}
```

- [ ] **Step 4: Run tests**

Run:

```bash
npm test -- tests/html-render.test.ts
npm test
```

Expected: all tests pass or only CLI integration tests from Task 2 remain skipped.

- [ ] **Step 5: Commit**

```bash
git add src/html/export.ts tests/html-render.test.ts
git commit -m "feat: orchestrate html export rendering"
```

## Task 6: Integrate HTML phase into exporter

**Files:**
- Modify: `src/exporter.ts`
- Test: `tests/exporter.test.ts`
- Unskip/adjust: `tests/cli.test.ts`

- [ ] **Step 1: Add failing exporter integration tests**

In `tests/exporter.test.ts`, add `readFileSync` is already imported. Add these tests inside `describe('exportSessions', ...)`:

```ts
it('generates html for approved files when enabled', async () => {
  const sourceRoot = makeTempDir();
  const exportDir = makeTempDir();
  await writeSession(sourceRoot, 'session.jsonl', '{"type":"session","id":"s1"}\n{"type":"message","id":"u1","message":{"role":"user","content":"hello"}}\n');

  const result = await exportSessions(
    config(sourceRoot, exportDir, { export: { html: { enabled: true, showRawEvents: false, subagentDirectoryNames: { claude: ['subagents'], pi: [] } } } as PplishConfig['export'] }),
    scanner([{ status: 'clean', scanner: 'test-scanner' }]),
    { force: false }
  );

  expect(result.htmlGenerated).toBe(1);
  expect(result.htmlSkipped).toBe(0);
  expect(result.htmlIndexPath).toBe(join(exportDir, 'html', 'index.html'));
  expect(readFileSync(join(exportDir, 'html', 'index.html'), 'utf8')).toContain('session.jsonl');
});

it('generates missing html for unchanged approved files', async () => {
  const sourceRoot = makeTempDir();
  const exportDir = makeTempDir();
  await writeSession(sourceRoot, 'session.jsonl', '{"type":"session","id":"s1"}\n');
  await exportSessions(
    config(sourceRoot, exportDir),
    scanner([{ status: 'clean', scanner: 'test-scanner' }]),
    { force: false }
  );

  const second = await exportSessions(
    config(sourceRoot, exportDir, { export: { html: { enabled: true, showRawEvents: false, subagentDirectoryNames: { claude: ['subagents'], pi: [] } } } as PplishConfig['export'] }),
    scanner([]),
    { force: false }
  );

  expect(second).toMatchObject({ scanned: 0, copied: 0, skipped: 1, htmlGenerated: 1, htmlSkipped: 0 });
  expect(existsSync(join(exportDir, 'html', 'index.html'))).toBe(true);
});

it('excludes claude subagent paths from html only', async () => {
  const sourceRoot = makeTempDir();
  const exportDir = makeTempDir();
  await writeSession(sourceRoot, 'project/subagents/worker.jsonl', '{"type":"user","message":{"role":"user","content":"hidden"}}\n');

  const result = await exportSessions(
    config(sourceRoot, exportDir, {
      export: { html: { enabled: true, showRawEvents: false, subagentDirectoryNames: { claude: ['subagents'], pi: [] } } } as PplishConfig['export'],
      harnesses: { claude: { allowedList: [sourceRoot], patterns: ['**/*.jsonl'] } }
    }),
    scanner([{ status: 'clean', scanner: 'test-scanner' }]),
    { force: false }
  );

  expect(existsSync(join(exportDir, 'claude', 'project', 'subagents', 'worker.jsonl'))).toBe(true);
  expect(result.htmlGenerated).toBe(0);
  expect(result.htmlSkipped).toBe(1);
  expect(readFileSync(join(exportDir, 'html', 'index.html'), 'utf8')).not.toContain('worker.jsonl');
});
```

In `tests/cli.test.ts`, add `readFileSync` to the first import:

```ts
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
```

Add this CLI integration test after `export accepts --html and --no-html override flags`:

```ts
it('export --html enables html output for one run', async () => {
  const sourceRoot = makeTempDir();
  const exportDir = join(makeTempDir(), 'exports');
  const configPath = join(makeTempDir(), 'config.json');
  writeFileSync(join(sourceRoot, 'session.jsonl'), '{"type":"session","id":"s1","timestamp":"2026-05-22T00:00:00.000Z"}\n', 'utf8');
  writeFileSync(
    configPath,
    JSON.stringify({ exportDir, harnesses: { pi: { allowedList: [sourceRoot], patterns: ['**/*.jsonl'] } } }),
    'utf8'
  );
  const scanFile = vi.fn<Scanner['scanFile']>().mockResolvedValue({ status: 'clean', scanner: 'test-scanner' });
  const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);

  await createCli({ scannerFactory: () => ({ scanFile }) }).parseAsync(['node', 'pplish', 'export', '--config', configPath, '--html']);

  expect(existsSync(join(exportDir, 'html', 'index.html'))).toBe(true);
  expect(readFileSync(join(exportDir, 'html', 'index.html'), 'utf8')).toContain('session.jsonl');
  expect(log).toHaveBeenCalledWith(expect.stringContaining('htmlGenerated=1'));
});
```

Add this CLI integration test after it:

```ts
it('export --no-html disables html output even when config enables it', async () => {
  const sourceRoot = makeTempDir();
  const exportDir = join(makeTempDir(), 'exports');
  const configPath = join(makeTempDir(), 'config.json');
  writeFileSync(join(sourceRoot, 'session.jsonl'), '{"type":"session","id":"s1"}\n', 'utf8');
  writeFileSync(
    configPath,
    JSON.stringify({
      exportDir,
      export: { html: { enabled: true } },
      harnesses: { pi: { allowedList: [sourceRoot], patterns: ['**/*.jsonl'] } }
    }),
    'utf8'
  );
  const scanFile = vi.fn<Scanner['scanFile']>().mockResolvedValue({ status: 'clean', scanner: 'test-scanner' });
  const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);

  await createCli({ scannerFactory: () => ({ scanFile }) }).parseAsync(['node', 'pplish', 'export', '--config', configPath, '--no-html']);

  expect(existsSync(join(exportDir, 'html', 'index.html'))).toBe(false);
  expect(log).toHaveBeenCalledWith(expect.not.stringContaining('htmlGenerated='));
});
```

- [ ] **Step 2: Run exporter and CLI tests and verify failure**

Run:

```bash
npm test -- tests/exporter.test.ts tests/cli.test.ts
```

Expected: HTML result fields missing and/or HTML files absent.

- [ ] **Step 3: Integrate renderer into exporter**

In `src/exporter.ts`, add import:

```ts
import { renderHtmlExports, type HtmlExportFile } from './html/export.js';
```

Extend `ExportResult` if not already done:

```ts
htmlGenerated?: number;
htmlSkipped?: number;
htmlIndexPath?: string;
```

After `const result...`, add:

```ts
const approvedForHtml = new Map<string, HtmlExportFile>();
```

After a successful copy/state approval, before `advanceProgress();`, add:

```ts
approvedForHtml.set(file.sourcePath, { harness: file.harness, relativePath: file.relativePath, exportedPath: targetKey, sourcePath: file.sourcePath });
```

In the `unchangedApproved` branch, before incrementing skipped or before `advanceProgress();`, add:

```ts
if (previous.exportedPath) {
  approvedForHtml.set(file.sourcePath, { harness: file.harness, relativePath: file.relativePath, exportedPath: previous.exportedPath, sourcePath: file.sourcePath });
}
```

After prune handling and before `await saveState(config.exportDir, state);`, add:

```ts
const htmlEnabled = options.htmlEnabled ?? config.export.html.enabled;
let htmlResult: Awaited<ReturnType<typeof renderHtmlExports>> | undefined;
if (htmlEnabled) {
  htmlResult = await renderHtmlExports({
    exportDir: config.exportDir,
    showRawEvents: config.export.html.showRawEvents,
    pruneStale: config.export.pruneStale,
    subagentDirectoryNames: config.export.html.subagentDirectoryNames,
    files: [...approvedForHtml.values()]
  });
}
```

Change final result construction to:

```ts
const finalResult = {
  ...result,
  ...(logPath ? { logPath } : {}),
  ...(htmlResult ? { htmlGenerated: htmlResult.generated, htmlSkipped: htmlResult.skipped, htmlIndexPath: htmlResult.indexPath } : {})
};
```

- [ ] **Step 4: Run targeted tests**

Run:

```bash
npm test -- tests/exporter.test.ts tests/cli.test.ts
```

Expected: all exporter and CLI tests pass.

- [ ] **Step 5: Run full tests and build**

Run:

```bash
npm test
npm run build
```

Expected: all tests pass and TypeScript compiles.

- [ ] **Step 6: Commit**

```bash
git add src/exporter.ts tests/exporter.test.ts tests/cli.test.ts
git commit -m "feat: generate html during export"
```

## Task 7: Document HTML export behavior

**Files:**
- Modify: `README.md`

- [ ] **Step 1: Update README command list and behavior text**

In `README.md`, change the command block to:

```md
pplish init [--config <path>] [--force]
pplish export [--config <path>] [--force] [--html|--no-html]
```

After the paragraph describing `pplish export`, add:

```md
When HTML export is enabled, `pplish export` also writes standalone HTML session viewers under `<exportDir>/html` and an index at `<exportDir>/html/index.html`. HTML is generated only from approved exported session files. Raw JSONL export behavior is unchanged.
```

- [ ] **Step 2: Update example config**

In the example config `export` object, add:

```json
"html": {
  "enabled": false,
  "showRawEvents": false,
  "subagentDirectoryNames": { "claude": ["subagents"], "pi": [] }
}
```

- [ ] **Step 3: Add safety/default bullet**

In Safety defaults, add:

```md
- HTML export, when enabled, renders only approved exported files and skips configured subagent directory names such as Claude Code `subagents`.
```

- [ ] **Step 4: Run docs-adjacent verification**

Run:

```bash
npm test
npm run build
```

Expected: all tests pass and build succeeds.

- [ ] **Step 5: Commit**

```bash
git add README.md
git commit -m "docs: document html session export"
```

## Task 8: Final verification

**Files:**
- No source edits expected unless verification finds a defect.

- [ ] **Step 1: Run full verification**

Run:

```bash
npm test
npm run build
```

Expected: Vitest reports all tests passing, and TypeScript build exits successfully.

- [ ] **Step 2: Manual smoke test**

Run:

```bash
SMOKE_DIR=$(mktemp -d)
mkdir -p "$SMOKE_DIR/source"
printf '%s\n' '{"type":"session","id":"smoke","timestamp":"2026-05-22T00:00:00.000Z"}' '{"type":"message","id":"u1","message":{"role":"user","content":"hello html"}}' > "$SMOKE_DIR/source/session.jsonl"
printf '{"exportDir":"%s/exports","scanner":{"failOpen":true},"export":{"html":{"enabled":true}},"harnesses":{"pi":{"allowedList":["%s/source"],"patterns":["**/*.jsonl"]}}}\n' "$SMOKE_DIR" "$SMOKE_DIR" > "$SMOKE_DIR/config.json"
npm run dev -- export --config "$SMOKE_DIR/config.json" --html
ls "$SMOKE_DIR/exports/html"
grep -q 'hello html' "$SMOKE_DIR/exports/html"/*.html
rm -rf "$SMOKE_DIR"
```

Expected: command prints a summary containing `htmlGenerated=1`, `index.html` plus one session HTML file exist, and `grep` succeeds.

- [ ] **Step 3: Check git status**

Run:

```bash
git status --short
```

Expected: no uncommitted source/test/doc changes from the implementation tasks. Existing unrelated workspace changes such as `.gitignore` or `.superpowers/` may remain if they predated implementation.

## Self-Review

Spec coverage:

- Config and CLI are covered by Tasks 1 and 2.
- Flat HTML layout, filenames, and index are covered by Tasks 3 through 5.
- Approved-only rendering, unchanged approved files, and subagent HTML-only filtering are covered by Task 6.
- Pi and Claude best-effort normalization plus raw-event hiding are covered by Task 3.
- Error handling, stale pruning, and HTML counts are covered by Tasks 5 and 6.
- Documentation and final verification are covered by Tasks 7 and 8.

No placeholders remain in the task steps; all new modules have concrete starter implementations and exact verification commands.
