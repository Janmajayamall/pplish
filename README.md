# pplish

`pplish` exports approved agent-harness session files to a local export directory after credential scanning.

## Commands

```sh
pplish init [--config <path>] [--force]
pplish export [--config <path>] [--force]
```

`pplish init` writes `~/.pplish/config.json` by default, or the path provided with `--config`. It refuses to overwrite an existing config unless `--force` is passed.

`pplish export` validates config, discovers configured session files, scans new or changed files for credentials, and copies approved files to `~/.pplish/exports` by default.

## Example config

```json
{
  "exportDir": "~/.pplish/exports",
  "scanner": { "type": "trufflehog", "failOpen": false, "timeoutMs": 30000 },
  "export": {
    "layout": "preserve-relative-paths",
    "pruneStale": false,
    "keepPreviousOnScanFailure": true,
    "logVerbosity": "minimal"
  },
  "harnesses": {
    "pi": { "allowedList": ["~/.pi/agent/sessions"], "patterns": ["**/*.jsonl"] },
    "claude": { "allowedList": ["~/.claude/projects"], "patterns": ["**/*.jsonl"] }
  }
}
```

## Safety defaults

- Discovery only searches configured allowed directories.
- Scanner failures fail closed by default.
- Files with detected credentials are skipped.
- Files skipped for safety reasons, such as credential detection, scanner failure, path collision, or similar issues, are logged under `<exportDir>/logs`.
- State is stored at `<exportDir>/state.json`.
- Unchanged approved files are not rescanned unless `--force` is passed.
- v1 treats session files as regular uncompressed files.
