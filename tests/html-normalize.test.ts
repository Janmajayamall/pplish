import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { MAX_FLAT_HTML_FILENAME_LENGTH, flatHtmlFileName, htmlOutputPath, isSubagentRelativePath } from '../src/html/filename.js';
import { readJsonlRecords } from '../src/html/jsonl.js';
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
      expect.objectContaining({
        kind: 'tool_call',
        role: 'tool',
        toolName: 'Read',
        toolCallId: 'tool-1',
        text: 'Read\n{\n  "file_path": "README.md"\n}'
      }),
      expect.objectContaining({ kind: 'tool_result', role: 'tool', toolCallId: 'tool-1', text: 'contents' })
    ]);
  });

  it('passes through normalization path metadata', () => {
    const normalized = normalizeSessionRecords({
      harness: 'pi',
      relativePath: 'project/session.jsonl',
      sourcePath: '/source/project/session.jsonl',
      exportedPath: 'pi/project/session.jsonl',
      htmlFileName: 'pi-project-session-12345678.html',
      records: piRecords,
      showRawEvents: false
    });

    expect(normalized).toMatchObject({
      sourcePath: '/source/project/session.jsonl',
      exportedPath: 'pi/project/session.jsonl',
      htmlFileName: 'pi-project-session-12345678.html'
    });
  });

  it('hides raw records by default and includes json-formatted text when configured', () => {
    const records = [{ type: 'unmodeled', value: 42 }];
    expect(normalizeSessionRecords({ harness: 'claude', relativePath: 'x.jsonl', records, showRawEvents: false }).entries).toEqual([]);
    expect(normalizeSessionRecords({ harness: 'claude', relativePath: 'x.jsonl', records, showRawEvents: true }).entries).toEqual([
      expect.objectContaining({
        kind: 'raw',
        role: 'raw',
        raw: { type: 'unmodeled', value: 42 },
        text: '{\n  "type": "unmodeled",\n  "value": 42\n}'
      })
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

  it('caps total html filename length while preserving readable prefix and hash suffix', () => {
    const longHarness = 'very-long-harness-name-'.repeat(20);
    const longRelativePath = `${'very-long-directory/'.repeat(20)}${'session-name-'.repeat(20)}.jsonl`;
    const fileName = flatHtmlFileName(longHarness, longRelativePath);

    expect(fileName).toMatch(/^[a-z0-9-]+-[a-f0-9]{8}\.html$/);
    expect(fileName.length).toBeLessThanOrEqual(MAX_FLAT_HTML_FILENAME_LENGTH);
    expect(flatHtmlFileName(longHarness, longRelativePath)).toBe(fileName);
    expect(flatHtmlFileName(`${longHarness}a`, longRelativePath)).not.toBe(fileName);
    expect(flatHtmlFileName(longHarness, `${longRelativePath}.different`)).not.toBe(fileName);
  });

  it('builds html output paths under an html directory', () => {
    expect(htmlOutputPath('/export', 'pi-session-abcd1234.html')).toBe(path.join('/export', 'html', 'pi-session-abcd1234.html'));
  });

  it('reads jsonl records and reports parse line numbers', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'pplish-html-'));
    const filePath = path.join(dir, 'session.jsonl');
    await writeFile(filePath, '{"a":1}\n\n{"b":2}\n', 'utf8');
    await expect(readJsonlRecords(filePath)).resolves.toEqual([{ a: 1 }, { b: 2 }]);

    const invalidPath = path.join(dir, 'invalid.jsonl');
    await writeFile(invalidPath, '{"ok":true}\nnot json\n', 'utf8');
    await expect(readJsonlRecords(invalidPath)).rejects.toThrow(`Invalid JSONL at ${invalidPath}:2`);
    await expect(readJsonlRecords(invalidPath)).rejects.toThrow(/Unexpected token|"not json" is not valid JSON/);
  });
});
