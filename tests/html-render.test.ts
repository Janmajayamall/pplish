import { describe, expect, it } from 'vitest';
import { renderIndexHtml, renderSessionHtml } from '../src/html/render.js';
import type { NormalizedSession } from '../src/html/types.js';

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
});
