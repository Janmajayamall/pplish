# pplish

`pplish` exports approved agent-harness session files to a local export directory after credential scanning.

## Commands

```sh
pplish init [--config <path>] [--force]
pplish export [--config <path>] [--force] [--html|--no-html]
```

`pplish init` writes `~/.pplish/config.json` by default, or the path provided with `--config`. It refuses to overwrite an existing config unless `--force` is passed.

`pplish export` validates config, discovers configured session files, scans new or changed files for credentials, and copies approved files to `~/.pplish/exports` by default.

`--html` enables HTML generation for that run. `--no-html` disables HTML generation for that run. If neither flag is passed, `export.html.enabled` controls whether HTML is generated.

When HTML export is enabled, `pplish export` also writes standalone HTML session viewers under `<exportDir>/html` and an index at `<exportDir>/html/index.html`. HTML is generated only from approved exported session files. Raw JSONL export behavior is unchanged.

When run in an interactive terminal, `pplish export` shows a progress bar while processing discovered files. Non-interactive runs, such as redirected output or CI logs, keep the plain one-line summary.

## Example config

```json
{
  "exportDir": "~/.pplish/exports",
  "scanner": { "type": "trufflehog", "failOpen": false, "timeoutMs": 30000 },
  "export": {
    "layout": "preserve-relative-paths",
    "pruneStale": false,
    "keepPreviousOnScanFailure": true,
    "logVerbosity": "minimal",
    "html": {
      "enabled": false,
      "showRawEvents": false,
      "subagentDirectoryNames": { "claude": ["subagents"], "pi": [] }
    }
  },
  "harnesses": {
    "pi": { "allowedList": ["~/.pi/agent/sessions"], "patterns": ["**/*.jsonl"] },
    "claude": { "allowedList": ["~/.claude/projects"], "patterns": ["**/*.jsonl"] }
  }
}
```

## Safety defaults

- Discovery only searches configured allowed directories.
- A harness with `allowedList: []` intentionally discovers no files for that harness.
- Scanner failures fail closed by default.
- Files with detected credentials are skipped.
- Files skipped for safety reasons, such as credential detection, scanner failure, path collision, or similar issues, are logged under `<exportDir>/logs`.
- State is stored at `<exportDir>/state.json`.
- Unchanged approved files are not rescanned unless `--force` is passed.
- HTML export, when enabled, renders only approved exported files and skips configured subagent directory names such as Claude Code subagents. This subagent filtering applies only to HTML generation; raw JSONL export behavior remains governed by normal discovery, scanning, and export.
- v1 treats session files as regular uncompressed files.
