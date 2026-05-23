import type { NormalizedEntry, NormalizedSession } from "./types.js";

function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function entryTitle(entry: NormalizedEntry): string {
  if (entry.kind === "tool_call" && entry.toolName) {
    return entry.toolName;
  }
  if (entry.kind === "tool_result" && entry.toolCallId) {
    return `tool result ${entry.toolCallId}`;
  }
  return entry.role;
}

function entryMeta(entry: NormalizedEntry): string {
  const parts = [entry.kind, entry.timestamp, entry.id].filter(Boolean);
  return parts.map(escapeHtml).join(" · ");
}

function renderEntry(entry: NormalizedEntry): string {
  const title = escapeHtml(entryTitle(entry));
  const toolName =
    entry.kind === "tool_call" && entry.toolName
      ? `<span class="tool-name">${escapeHtml(entry.toolName)}</span>`
      : "";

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
    .map(
      (entry) =>
        `<li><span>${escapeHtml(entry.role)}</span><small>${escapeHtml(entryTitle(entry))}</small></li>`,
    )
    .join("\n          ");

  return `<aside class="sidebar">
        <div class="tree-title">Session Export</div>
        <dl>
          <dt>Harness</dt><dd>${escapeHtml(session.harness)}</dd>
          <dt>Path</dt><dd>${escapeHtml(session.relativePath)}</dd>
          ${session.sessionId ? `<dt>Session</dt><dd>${escapeHtml(session.sessionId)}</dd>` : ""}
          ${session.cwd ? `<dt>CWD</dt><dd>${escapeHtml(session.cwd)}</dd>` : ""}
        </dl>
        <nav class="tree"><ul>
          ${entries}
        </ul></nav>
      </aside>`;
}

const baseStyles = `
    :root {
      --accent: #5a8080;
      --border: #547da7;
      --borderMuted: #b0b0b0;
      --muted: #6c6c6c;
      --dim: #767676;
      --text: #1f2328;
      --selectedBg: #d0d0e0;
      --userMessageBg: #e8e8e8;
      --userMessageText: #1f2328;
      --toolPendingBg: #e8e8f0;
      --toolSuccessBg: #e8f0e8;
      --toolErrorBg: #f0e8e8;
      --exportPageBg: #f8f8f8;
      --exportCardBg: #ffffff;
      --exportInfoBg: #fffae6;
      --body-bg: #f8f8f8;
      --container-bg: #ffffff;
      --info-bg: #fffae6;
    }
    * { margin: 0; padding: 0; box-sizing: border-box; }
    body {
      margin: 0;
      background: var(--body-bg);
      color: var(--text);
      font-family: ui-monospace, 'Cascadia Code', 'Source Code Pro', Menlo, Consolas, 'DejaVu Sans Mono', monospace;
      font-size: 12px;
      line-height: 18px;
    }
    a { color: var(--border); text-decoration: none; }
    a:hover { text-decoration: underline; }
    .layout { display: grid; grid-template-columns: minmax(260px, 400px) 1fr; min-height: 100vh; }
    .sidebar { background: var(--container-bg); border-right: 1px solid var(--dim); padding: 16px; overflow-wrap: anywhere; }
    .tree-title { color: var(--accent); font-size: 16px; font-weight: 700; margin-bottom: 16px; }
    dl { display: grid; grid-template-columns: auto 1fr; gap: 6px 10px; margin: 0 0 18px; }
    dt { color: var(--muted); }
    dd { margin: 0; }
    .tree ul, .index-list { list-style: none; margin: 0; padding: 0; }
    .tree li { border-left: 1px solid var(--borderMuted); padding: 4px 0 4px 10px; }
    .tree small, .entry-meta, .session-meta { color: var(--muted); }
    main { padding: 24px; }
    h1 { margin: 0 0 8px; font-size: 22px; line-height: 28px; }
    .subtitle { color: var(--muted); margin-bottom: 24px; }
    .message-card, .harness-group {
      background: var(--container-bg);
      border: 1px solid var(--dim);
      border-radius: 4px;
      margin: 0 0 14px;
      overflow: hidden;
    }
    .message-header { align-items: center; background: var(--info-bg); border-bottom: 1px solid var(--borderMuted); display: flex; gap: 12px; padding: 8px 10px; }
    .role, .tool-name { color: var(--accent); font-weight: 700; }
    .entry-meta { margin-left: auto; font-size: 11px; }
    .message-text { margin: 0; padding: 12px; white-space: pre-wrap; word-break: break-word; font: inherit; line-height: 18px; }
    .harness-group { padding: 14px; }
    .harness-group h2 { margin: 0 0 12px; color: var(--accent); font-size: 16px; }
    .index-list li { background: var(--body-bg); border: 1px solid var(--borderMuted); border-radius: 3px; margin: 0 0 8px; padding: 10px 12px; }
    .index-list a { color: var(--text); font-weight: 700; }
    .session-meta { margin-top: 4px; }
`;

export function renderSessionHtml(session: NormalizedSession): string {
  const data = escapeHtml(JSON.stringify(session));
  const entries = session.entries.map(renderEntry).join("\n");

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
    session.sessionId ? `Session: ${session.sessionId}` : undefined,
    session.timestamp ? `Timestamp: ${session.timestamp}` : undefined,
  ].filter(Boolean);

  return parts.map(escapeHtml).join(" · ");
}

function readableParentName(segment: string): string {
  const piEncodedPath = /^--(.+)--$/.exec(segment);
  if (piEncodedPath) {
    return piEncodedPath[1].split("-").filter(Boolean).at(-1) ?? segment;
  }
  return segment;
}

function sessionParentName(session: NormalizedSession): string {
  const segments = session.relativePath.split(/[\\/]+/).filter(Boolean);
  if (segments.length >= 2) {
    return readableParentName(segments[segments.length - 2]);
  }
  return readableParentName(
    segments[0]?.replace(/\.jsonl$/i, "") || session.harness,
  );
}

function formattedTimestamp(timestamp: string | undefined): string {
  if (!timestamp) {
    return "unknown time";
  }

  const match = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2})[:-](\d{2})/.exec(
    timestamp,
  );
  if (match) {
    return `${match[1]}-${match[2]}-${match[3]} ${match[4]}:${match[5]}`;
  }

  return timestamp;
}

function baseIndexDisplayName(session: NormalizedSession): string {
  return `${sessionParentName(session)} · ${formattedTimestamp(session.timestamp)}`;
}

function indexDisplayNames(
  sessions: NormalizedSession[],
): Map<NormalizedSession, string> {
  const seen = new Map<string, number>();
  const names = new Map<NormalizedSession, string>();

  for (const session of sessions) {
    const baseName = baseIndexDisplayName(session);
    const count = (seen.get(baseName) ?? 0) + 1;
    seen.set(baseName, count);
    names.set(session, count === 1 ? baseName : `${baseName} (${count})`);
  }

  return names;
}

export function renderIndexHtml(sessions: NormalizedSession[]): string {
  const sorted = [...sessions].sort(
    (a, b) =>
      a.harness.localeCompare(b.harness) ||
      a.relativePath.localeCompare(b.relativePath),
  );
  const displayNames = indexDisplayNames(sorted);
  const groups = new Map<string, NormalizedSession[]>();

  for (const session of sorted) {
    const group = groups.get(session.harness) ?? [];
    group.push(session);
    groups.set(session.harness, group);
  }

  const groupHtml = [...groups.entries()]
    .map(
      ([harness, groupSessions]) => `<section class="harness-group">
        <h2>${escapeHtml(harness)}</h2>
        <ul class="index-list">
          ${groupSessions.map((session) => `<li><a href="${escapeHtml(session.htmlFileName ?? "#")}">${escapeHtml(displayNames.get(session))}</a><div class="session-meta">${renderIndexSessionMeta(session)}</div></li>`).join("\n          ")}
        </ul>
      </section>`,
    )
    .join("\n");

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
    <h1>Coding agent session Exports</h1>
    <div class="subtitle">${escapeHtml(sessions.length)} exported sessions</div>
    ${groupHtml || '<p class="subtitle">No sessions found.</p>'}
  </main>
</body>
</html>`;
}
