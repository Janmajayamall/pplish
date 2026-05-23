import type { NormalizedEntry, NormalizedSession } from './types.js';

function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function entryTitle(entry: NormalizedEntry): string {
  if (entry.kind === 'tool_call' && entry.toolName) {
    return entry.toolName;
  }
  if (entry.kind === 'tool_result' && entry.toolCallId) {
    return `tool result ${entry.toolCallId}`;
  }
  return entry.role;
}

function entryMeta(entry: NormalizedEntry): string {
  const parts = [entry.kind, entry.timestamp, entry.id].filter(Boolean);
  return parts.map(escapeHtml).join(' · ');
}

function renderEntry(entry: NormalizedEntry): string {
  const title = escapeHtml(entryTitle(entry));
  const toolName = entry.kind === 'tool_call' && entry.toolName
    ? `<span class="tool-name">${escapeHtml(entry.toolName)}</span>`
    : '';

  return `<article class="message-card ${escapeHtml(entry.role)}">
        <header class="message-header">
          <span class="role">${title}</span>
          ${toolName}
          <span class="entry-meta">${entryMeta(entry)}</span>
        </header>
        <pre class="message-text">${escapeHtml(entry.text)}</pre>
      </article>`;
}

function renderSessionSidebar(session: NormalizedSession): string {
  const entries = session.entries
    .map((entry) => `<li><span>${escapeHtml(entry.role)}</span><small>${escapeHtml(entryTitle(entry))}</small></li>`)
    .join('\n          ');

  return `<aside class="sidebar">
        <div class="tree-title">Session Export</div>
        <dl>
          <dt>Harness</dt><dd>${escapeHtml(session.harness)}</dd>
          <dt>Path</dt><dd>${escapeHtml(session.relativePath)}</dd>
          ${session.sessionId ? `<dt>Session</dt><dd>${escapeHtml(session.sessionId)}</dd>` : ''}
          ${session.cwd ? `<dt>CWD</dt><dd>${escapeHtml(session.cwd)}</dd>` : ''}
        </dl>
        <nav class="tree"><ul>
          ${entries}
        </ul></nav>
      </aside>`;
}

const baseStyles = `
    :root { color-scheme: dark; --bg: #111318; --panel: #171b22; --card: #1d222b; --muted: #8b95a7; --text: #e6edf3; --accent: #7dd3fc; --border: #2d3440; }
    * { box-sizing: border-box; }
    body { margin: 0; background: var(--bg); color: var(--text); font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", monospace; }
    a { color: var(--accent); text-decoration: none; }
    a:hover { text-decoration: underline; }
    .layout { display: grid; grid-template-columns: minmax(240px, 320px) 1fr; min-height: 100vh; }
    .sidebar { background: var(--panel); border-right: 1px solid var(--border); padding: 24px; overflow-wrap: anywhere; }
    .tree-title { color: var(--accent); font-size: 18px; font-weight: 700; margin-bottom: 20px; }
    dl { display: grid; grid-template-columns: auto 1fr; gap: 8px 12px; margin: 0 0 24px; }
    dt { color: var(--muted); }
    dd { margin: 0; }
    .tree ul, .index-list { list-style: none; margin: 0; padding: 0; }
    .tree li, .index-list li { border-left: 1px solid var(--border); padding: 6px 0 6px 12px; }
    .tree small, .entry-meta, .session-meta { color: var(--muted); }
    main { padding: 28px; }
    h1 { margin: 0 0 8px; font-size: 26px; }
    .subtitle { color: var(--muted); margin-bottom: 28px; }
    .message-card { background: var(--card); border: 1px solid var(--border); border-radius: 12px; margin: 0 0 16px; overflow: hidden; box-shadow: 0 12px 32px rgba(0,0,0,.2); }
    .message-header { align-items: center; border-bottom: 1px solid var(--border); display: flex; gap: 12px; padding: 12px 14px; }
    .role, .tool-name { color: var(--accent); font-weight: 700; }
    .entry-meta { margin-left: auto; font-size: 12px; }
    .message-text { margin: 0; padding: 16px; white-space: pre-wrap; word-break: break-word; font: inherit; line-height: 1.5; }
    .harness-group { background: var(--panel); border: 1px solid var(--border); border-radius: 12px; margin: 0 0 18px; padding: 18px; }
    .harness-group h2 { margin: 0 0 14px; color: var(--accent); }
`;

export function renderSessionHtml(session: NormalizedSession): string {
  const data = escapeHtml(JSON.stringify(session));
  const entries = session.entries.map(renderEntry).join('\n');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Session Export</title>
  <style>${baseStyles}</style>
</head>
<body data-session-json="${data}">
  <div class="layout">
    ${renderSessionSidebar(session)}
    <main>
      <h1>Session Export</h1>
      <div class="subtitle">${escapeHtml(session.harness)} · ${escapeHtml(session.relativePath)}</div>
      ${entries || '<p class="subtitle">No entries found.</p>'}
    </main>
  </div>
</body>
</html>`;
}

function renderIndexSessionMeta(session: NormalizedSession): string {
  const parts = [
    `${session.entries.length} entries`,
    session.exportedPath ? `Raw JSONL: ${session.exportedPath}` : undefined,
    session.htmlFileName ? `HTML: ${session.htmlFileName}` : undefined,
    session.sessionId ? `Session: ${session.sessionId}` : undefined,
    session.timestamp ? `Timestamp: ${session.timestamp}` : undefined
  ].filter(Boolean);

  return parts.map(escapeHtml).join(' · ');
}

export function renderIndexHtml(sessions: NormalizedSession[]): string {
  const sorted = [...sessions].sort((a, b) => a.harness.localeCompare(b.harness) || a.relativePath.localeCompare(b.relativePath));
  const groups = new Map<string, NormalizedSession[]>();

  for (const session of sorted) {
    const group = groups.get(session.harness) ?? [];
    group.push(session);
    groups.set(session.harness, group);
  }

  const groupHtml = [...groups.entries()].map(([harness, groupSessions]) => `<section class="harness-group">
        <h2>${escapeHtml(harness)}</h2>
        <ul class="index-list">
          ${groupSessions.map((session) => `<li><a href="${escapeHtml(session.htmlFileName ?? '#')}">${escapeHtml(session.relativePath)}</a><div class="session-meta">${renderIndexSessionMeta(session)}</div></li>`).join('\n          ')}
        </ul>
      </section>`).join('\n');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>HTML Session Exports</title>
  <style>${baseStyles}</style>
</head>
<body>
  <main>
    <h1>HTML Session Exports</h1>
    <div class="subtitle">${escapeHtml(sessions.length)} exported sessions</div>
    ${groupHtml || '<p class="subtitle">No sessions found.</p>'}
  </main>
</body>
</html>`;
}
