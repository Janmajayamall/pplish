# HTML Session Export Design

## Overview

Add an optional HTML export mode to `pplish export`. When enabled, `pplish` renders approved main-agent session JSONL files as standalone HTML pages and writes a styled index at `<exportDir>/html/index.html`.

The raw JSONL export behavior remains unchanged. HTML rendering is an additional output generated only from files that have passed credential scanning and have been approved into the export directory.

## Configuration and CLI

Add structured HTML configuration under `export`:

```json
{
  "export": {
    "html": {
      "enabled": false,
      "showRawEvents": false,
      "subagentDirectoryNames": {
        "claude": ["subagents"],
        "pi": []
      }
    }
  }
}
```

Defaults:

- `enabled: false`
- `showRawEvents: false`
- default subagent directory names: `claude: ["subagents"]`, `pi: []`
- user config may override or add harness-specific subagent directory names

CLI overrides:

- `pplish export --html` enables HTML for that run
- `pplish export --no-html` disables HTML for that run
- if neither flag is present, config controls whether HTML is generated

The subagent filtering configuration applies only to HTML generation. It does not change raw discovery, scanning, copying, or state semantics.

## Export Flow and File Layout

The existing scan/copy/state pipeline remains the source of truth. HTML generation runs when enabled and uses only approved exported JSONL files under `exportDir`.

For each discovered file:

1. Discover, scan, copy, and update state using the existing behavior.
2. If the file is approved, consider it for HTML generation.
3. If the file is unchanged and skipped by normal export caching, still check whether its HTML page is missing or stale.
4. If the file is skipped for credentials, scanner failure, path collision, unreadability, or any other safety reason, do not render it.

HTML output is flat:

- index: `<exportDir>/html/index.html`
- session pages: `<exportDir>/html/<stable-safe-name>.html`

Session page filenames are stable and collision-safe. Use the harness name, sanitized relative path, and a short deterministic hash, for example:

- `pi-foo-session-1a2b3c4d.html`
- `claude-project-a-transcript-9f8e7d6c.html`

The index displays the original harness and relative path, so users do not need to infer meaning from the flattened filename.

## Main-Agent Filtering

Pi subagent sessions are not stored separately, so no Pi HTML filtering is needed by default.

For Claude Code and other harnesses, HTML generation skips any file whose relative path contains a directory segment listed in `export.html.subagentDirectoryNames[harness]`. The default Claude setting skips any path with a `subagents` directory segment.

Skipped subagent files may still be exported as raw JSONL. They are excluded only from generated HTML pages and from `index.html`.

## Rendering Architecture

Create a maintainable renderer inspired by `tmp/session.html` rather than copying that file wholesale. The renderer should produce standalone HTML files that work offline.

Renderer goals:

- match the example session HTML's monospace visual style, message hierarchy, sidebar/tree feel, markdown rendering, and tool-call/tool-result presentation as closely as practical
- render session content from a normalized internal model
- embed normalized session data in each HTML file
- escape all session-controlled content before insertion into HTML
- hide `other/raw` events by default unless enabled

Recommended internal modules:

- JSONL reader/parser
- harness-specific normalizers
- shared normalized session model
- session HTML template renderer
- index HTML template renderer
- filename/path helpers

## Session Normalization

Pi sessions map directly into the normalized model where fields correspond to the example renderer's concepts.

Claude Code sessions are mapped best-effort into the same model:

- user, assistant, system, and tool messages become corresponding entries
- Claude tool-use and tool-result blocks become Pi-like tool call/result entries where possible
- session, model, settings, usage, or metadata records map to Pi-like counterparts when a clear counterpart exists
- records without a clear counterpart become `other/raw`

`other/raw` events are hidden by default in generated HTML. They can be included when `export.html.showRawEvents` is true, and the viewer should make them distinguishable from first-class conversation entries.

## Index Page

`<exportDir>/html/index.html` uses the same visual language as session pages.

It lists only successfully generated session pages, grouped by harness name and sorted by harness then relative path. Each row links to the flattened HTML file and shows useful metadata when available:

- harness
- original relative path
- exported raw JSONL path
- generated HTML filename
- session id and timestamp if parsed

## Errors and Stale Files

HTML generation failures do not remove approved raw exports. A failed session render is recorded as an HTML warning/skip and export continues.

`index.html` includes only successfully generated session pages. If index generation fails, `pplish export` should fail the command because the HTML export is incomplete.

When `pruneStale` is enabled, stale HTML files for sessions that are no longer approved/rendered should be pruned. When `pruneStale` is disabled, stale HTML files may remain.

## Progress and Results

Extend the export result with HTML-specific counts when HTML is enabled, for example:

- `htmlGenerated`
- `htmlSkipped`
- `htmlIndexPath`

The CLI summary includes HTML counts only when HTML is enabled. Existing TTY progress remains focused on discovered raw session files; v1 does not need a second HTML progress bar.

## Testing Plan

Add tests for:

- config defaults and validation for `export.html`
- starter config output for HTML settings
- CLI `--html` and `--no-html` override behavior
- Pi JSONL normalization and rendering
- Claude Code best-effort normalization
- unknown Claude records mapped to `other/raw`
- `showRawEvents` controlling raw event visibility
- HTML generated only for approved files
- HTML generated for unchanged approved files when missing or stale
- Claude `subagents` directories excluded from HTML only
- flat session filenames stable and collision-safe
- index grouping and sorting by harness
- render failures not breaking raw export
- index generation failure failing the export command
- stale HTML pruning when `pruneStale` is enabled
