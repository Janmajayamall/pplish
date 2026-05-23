import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { renderHtmlExports } from '../src/html/export.js';
import { renderIndexHtml, renderSessionHtml } from '../src/html/render.js';
import type { NormalizedSession } from '../src/html/types.js';

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'pplish-html-render-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function session(overrides: Partial<NormalizedSession> = {}): NormalizedSession {
  return {
    harness: 'pi',
    relativePath: 'project/session.jsonl',
    htmlFileName: 'pi-project-session.html',
    sessionId: 'session-1',
    timestamp: '2026-05-22T20:43:39.951Z',
    cwd: '/repo',
    entries: [
      {
        kind: 'message',
        id: 'u1',
        parentId: null,
        role: 'user',
        timestamp: '2026-05-22T20:44:00.000Z',
        text: 'hello <script>alert(1)</script>'
      },
      {
        kind: 'message',
        id: 'a1',
        parentId: 'u1',
        role: 'assistant',
        text: 'safe reply'
      },
      {
        kind: 'tool_call',
        id: 't1',
        role: 'tool',
        toolName: 'Read<File>',
        toolCallId: 'tool-1',
        text: 'Read<File>\n{"path":"README.md"}',
        toolInput: { path: 'README.md' }
      },
      {
        kind: 'tool_result',
        id: 'tr1',
        role: 'tool',
        toolCallId: 'tool-1',
        text: 'file contents'
      }
    ],
    ...overrides
  };
}

describe('html rendering', () => {
  it('renders standalone escaped session html with embedded data and entries', () => {
    const html = renderSessionHtml(session());

    expect(html.startsWith('<!DOCTYPE html>')).toBe(true);
    expect(html).toContain('<title>Session Export</title>');
    expect(html).toContain('Session Export');
    expect(html).toContain('data-session-json=');
    expect(html).toContain('hello &lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).not.toContain('hello <script>alert(1)</script>');
    expect(html).toContain('assistant');
    expect(html).toContain('file contents');
    expect(html).toContain('Read&lt;File&gt;');
    expect(html).toContain('sidebar');
    expect(html).toContain('message-card');
  });

  it('renders approved exports and skips configured subagent paths in the index', async () => {
    const exportDir = makeTempDir();
    await mkdir(join(exportDir, 'pi', 'project'), { recursive: true });
    await mkdir(join(exportDir, 'pi', 'project', '.agents'), { recursive: true });
    writeFileSync(join(exportDir, 'pi', 'project', 'session.jsonl'), [
      JSON.stringify({ type: 'session', id: 'session-main', timestamp: '2026-05-22T20:43:39.951Z', cwd: '/repo' }),
      JSON.stringify({ type: 'message', id: 'u1', message: { role: 'user', content: 'hello from main' } })
    ].join('\n'), 'utf8');
    writeFileSync(join(exportDir, 'pi', 'project', '.agents', 'worker.jsonl'), [
      JSON.stringify({ type: 'session', id: 'session-worker', timestamp: '2026-05-22T20:43:39.951Z', cwd: '/repo' }),
      JSON.stringify({ type: 'message', id: 'u2', message: { role: 'user', content: 'hello from subagent' } })
    ].join('\n'), 'utf8');

    const result = await renderHtmlExports({
      exportDir,
      showRawEvents: false,
      pruneStale: false,
      subagentDirectoryNames: { pi: ['.agents'] },
      files: [
        {
          harness: 'pi',
          relativePath: 'project/session.jsonl',
          exportedPath: 'pi/project/session.jsonl',
          sourcePath: '/source/project/session.jsonl'
        },
        {
          harness: 'pi',
          relativePath: 'project/.agents/worker.jsonl',
          exportedPath: 'pi/project/.agents/worker.jsonl',
          sourcePath: '/source/project/.agents/worker.jsonl'
        }
      ]
    });

    expect(result.skipped).toBe(1);
    expect(result.warnings).toEqual([]);
    expect(result.indexPath).toBe(join(exportDir, 'html', 'index.html'));
    expect(result.generated).toHaveLength(1);
    expect(existsSync(result.generated[0])).toBe(true);

    const sessionHtml = readFileSync(result.generated[0], 'utf8');
    expect(sessionHtml).toContain('hello from main');
    expect(sessionHtml).toContain('/source/project/session.jsonl');
    expect(sessionHtml).not.toContain('hello from subagent');

    const indexHtml = readFileSync(result.indexPath, 'utf8');
    expect(indexHtml).toContain('project/session.jsonl');
    expect(indexHtml).not.toContain('project/.agents/worker.jsonl');
  });

  it('continues rendering valid sessions when another exported JSONL is invalid or missing', async () => {
    const exportDir = makeTempDir();
    await mkdir(join(exportDir, 'pi', 'project'), { recursive: true });
    writeFileSync(join(exportDir, 'pi', 'project', 'valid.jsonl'), [
      JSON.stringify({ type: 'session', id: 'session-valid', timestamp: '2026-05-22T20:43:39.951Z', cwd: '/repo' }),
      JSON.stringify({ type: 'message', id: 'u1', message: { role: 'user', content: 'valid session' } })
    ].join('\n'), 'utf8');
    writeFileSync(join(exportDir, 'pi', 'project', 'invalid.jsonl'), '{not json}\n', 'utf8');

    const result = await renderHtmlExports({
      exportDir,
      showRawEvents: false,
      pruneStale: false,
      subagentDirectoryNames: {},
      files: [
        {
          harness: 'pi',
          relativePath: 'project/valid.jsonl',
          exportedPath: 'pi/project/valid.jsonl',
          sourcePath: '/source/project/valid.jsonl'
        },
        {
          harness: 'pi',
          relativePath: 'project/invalid.jsonl',
          exportedPath: 'pi/project/invalid.jsonl',
          sourcePath: '/source/project/invalid.jsonl'
        },
        {
          harness: 'pi',
          relativePath: 'project/missing.jsonl',
          exportedPath: 'pi/project/missing.jsonl',
          sourcePath: '/source/project/missing.jsonl'
        }
      ]
    });

    expect(result.skipped).toBe(2);
    expect(result.warnings).toHaveLength(2);
    expect(result.warnings[0]).toContain('Failed to render pi:project/invalid.jsonl: Invalid JSONL');
    expect(result.warnings[1]).toContain('Failed to render pi:project/missing.jsonl:');
    expect(result.generated).toHaveLength(1);
    expect(existsSync(result.generated[0])).toBe(true);
    expect(existsSync(result.indexPath)).toBe(true);

    const sessionHtml = readFileSync(result.generated[0], 'utf8');
    expect(sessionHtml).toContain('valid session');

    const indexHtml = readFileSync(result.indexPath, 'utf8');
    expect(indexHtml).toContain('project/valid.jsonl');
    expect(indexHtml).not.toContain('project/invalid.jsonl');
    expect(indexHtml).not.toContain('project/missing.jsonl');
  });

  it('warns and skips exported paths that are absolute or traverse outside the export directory', async () => {
    const exportDir = makeTempDir();
    await mkdir(join(exportDir, 'pi', 'project'), { recursive: true });
    writeFileSync(join(exportDir, 'pi', 'project', 'valid.jsonl'), [
      JSON.stringify({ type: 'session', id: 'session-valid', timestamp: '2026-05-22T20:43:39.951Z', cwd: '/repo' }),
      JSON.stringify({ type: 'message', id: 'u1', message: { role: 'user', content: 'safe session' } })
    ].join('\n'), 'utf8');

    const result = await renderHtmlExports({
      exportDir,
      showRawEvents: false,
      pruneStale: false,
      subagentDirectoryNames: {},
      files: [
        {
          harness: 'pi',
          relativePath: 'project/valid.jsonl',
          exportedPath: 'pi/project/valid.jsonl',
          sourcePath: '/source/project/valid.jsonl'
        },
        {
          harness: 'pi',
          relativePath: 'project/absolute.jsonl',
          exportedPath: join(exportDir, 'pi', 'project', 'valid.jsonl'),
          sourcePath: '/source/project/absolute.jsonl'
        },
        {
          harness: 'pi',
          relativePath: 'project/traversal.jsonl',
          exportedPath: '../outside.jsonl',
          sourcePath: '/source/project/traversal.jsonl'
        }
      ]
    });

    expect(result.skipped).toBe(2);
    expect(result.warnings).toEqual([
      expect.stringContaining('Unsafe exported path'),
      expect.stringContaining('Unsafe exported path')
    ]);
    expect(result.generated).toHaveLength(1);
    expect(readFileSync(result.generated[0], 'utf8')).toContain('safe session');
    expect(readFileSync(result.indexPath, 'utf8')).toContain('project/valid.jsonl');
  });

  it('prunes stale html files while preserving index and current generated files', async () => {
    const exportDir = makeTempDir();
    await mkdir(join(exportDir, 'pi', 'project'), { recursive: true });
    await mkdir(join(exportDir, 'html'), { recursive: true });
    writeFileSync(join(exportDir, 'pi', 'project', 'current.jsonl'), [
      JSON.stringify({ type: 'session', id: 'session-current', timestamp: '2026-05-22T20:43:39.951Z', cwd: '/repo' }),
      JSON.stringify({ type: 'message', id: 'u1', message: { role: 'user', content: 'current session' } })
    ].join('\n'), 'utf8');
    writeFileSync(join(exportDir, 'html', 'stale.html'), 'stale', 'utf8');
    writeFileSync(join(exportDir, 'html', 'index.html'), 'old index', 'utf8');
    writeFileSync(join(exportDir, 'html', 'notes.txt'), 'not html', 'utf8');

    const result = await renderHtmlExports({
      exportDir,
      showRawEvents: false,
      pruneStale: true,
      subagentDirectoryNames: {},
      files: [
        {
          harness: 'pi',
          relativePath: 'project/current.jsonl',
          exportedPath: 'pi/project/current.jsonl',
          sourcePath: '/source/project/current.jsonl'
        }
      ]
    });

    expect(result.skipped).toBe(0);
    expect(result.warnings).toEqual([]);
    expect(existsSync(join(exportDir, 'html', 'stale.html'))).toBe(false);
    expect(existsSync(result.indexPath)).toBe(true);
    expect(existsSync(result.generated[0])).toBe(true);
    expect(existsSync(join(exportDir, 'html', 'notes.txt'))).toBe(true);
    expect(readFileSync(result.indexPath, 'utf8')).toContain('project/current.jsonl');
    expect(readFileSync(result.generated[0], 'utf8')).toContain('current session');
  });

  it('renders standalone index html grouped and sorted by harness then relative path', () => {
    const sessions: NormalizedSession[] = [
      session({ harness: 'pi', relativePath: 'z/session.jsonl', htmlFileName: 'pi-z.html', entries: [] }),
      session({ harness: 'claude', relativePath: 'b/session.jsonl', htmlFileName: 'claude-b.html', entries: [] }),
      session({ harness: 'claude', relativePath: 'a/<unsafe>.jsonl', htmlFileName: 'claude-a.html', entries: [] })
    ];

    const html = renderIndexHtml(sessions);

    expect(html.startsWith('<!DOCTYPE html>')).toBe(true);
    expect(html).toContain('<title>HTML Session Exports</title>');
    expect(html).toContain('HTML Session Exports');
    expect(html).toContain('href="claude-a.html"');
    expect(html).toContain('href="claude-b.html"');
    expect(html).toContain('href="pi-z.html"');
    expect(html).toContain('a/&lt;unsafe&gt;.jsonl');

    const claudeHeading = html.indexOf('>claude<');
    const claudeA = html.indexOf('a/&lt;unsafe&gt;.jsonl');
    const claudeB = html.indexOf('b/session.jsonl');
    const piHeading = html.indexOf('>pi<');
    const piZ = html.indexOf('z/session.jsonl');

    expect(claudeHeading).toBeGreaterThan(-1);
    expect(claudeHeading).toBeLessThan(claudeA);
    expect(claudeA).toBeLessThan(claudeB);
    expect(claudeB).toBeLessThan(piHeading);
    expect(piHeading).toBeLessThan(piZ);
  });

  it('renders visible index metadata for each session row', () => {
    const html = renderIndexHtml([
      session({
        relativePath: 'project/session.jsonl',
        exportedPath: 'pi/project/session.jsonl',
        htmlFileName: 'pi-project-session-abcd1234.html',
        sessionId: 'session-123',
        timestamp: '2026-05-22T20:43:39.951Z',
        entries: []
      })
    ]);

    expect(html).toContain('project/session.jsonl');
    expect(html).toContain('Raw JSONL: pi/project/session.jsonl');
    expect(html).toContain('HTML: pi-project-session-abcd1234.html');
    expect(html).toContain('Session: session-123');
    expect(html).toContain('Timestamp: 2026-05-22T20:43:39.951Z');
  });
});
