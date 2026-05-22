# pplish CLI Export Design

## Overview

`pplish` is a TypeScript Node.js CLI that exports approved agent-harness session files into a defined export directory. The default export directory is `~/.pplish/exports`. Users control what may be searched through `~/.pplish/config.json`, which defines an allowed list of source directories per harness.

Before a session file is exported, `pplish` scans it for credentials through a scanner interface. The initial scanner implementation shells out to the TruffleHog CLI. Files with detected credentials are skipped and recorded in a timestamped run log under `exports/logs`. Scanner failures fail closed by default.

## Goals

- Provide a safe CLI for exporting session files from Pi, Claude, and custom agent harnesses.
- Restrict discovery to configured allowed directories.
- Avoid exporting files that contain detected credentials.
- Avoid unnecessary rescans by tracking SHA-256 hashes in central state.
- Keep the implementation modular so new harnesses and scanners can be added later.

## Non-goals for v1

- Interactive init wizard.
- Dry run mode.
- Redaction or sanitized exports.
- Dynamic third-party plugin loading.
- Automatic scanner installation.
- Pruning stale exports by default.

## CLI

`pplish` has two v1 commands:

```text
pplish init [--config <path>] [--force]
pplish export [--config <path>] [--force]
```

`pplish init` creates `~/.pplish/config.json` with starter configuration by default, or writes the starter configuration to the path provided with `--config`. If the config already exists, it refuses to overwrite unless `--force` is passed.

`pplish export` validates configuration before doing any discovery, scanning, copying, state writes, or log writes. `--force` causes all discovered files to be rescanned even when their hash is unchanged.

## Configuration

Default config path:

```text
~/.pplish/config.json
```

Starter config shape:

```json
{
  "exportDir": "~/.pplish/exports",
  "scanner": {
    "type": "trufflehog",
    "failOpen": false
  },
  "export": {
    "layout": "preserve-relative-paths",
    "pruneStale": false,
    "keepPreviousOnScanFailure": true,
    "logVerbosity": "minimal"
  },
  "harnesses": {
    "pi": {
      "allowedList": ["~/.pi/agent/sessions"],
      "patterns": ["**/*.jsonl"],
      "additionalPatterns": []
    },
    "claude": {
      "allowedList": ["~/.claude/projects"],
      "patterns": ["**/*.jsonl"],
      "additionalPatterns": []
    },
    "customHarness": {
      "allowedList": ["/absolute/path/to/sessions"],
      "patterns": ["**/*.json", "**/*.jsonl"],
      "additionalPatterns": []
    }
  }
}
```

Configuration validation checks JSON syntax, required fields, supported option values, path expansion, allowed-list shape, glob patterns, scanner configuration, and whether the export directory can be created or written. Invalid configuration blocks export entirely.

## Architecture

The codebase is split into focused modules:

- **CLI layer**: parses commands and options, then calls the core workflow.
- **Config module**: loads config, expands `~`, applies defaults, and validates settings.
- **Harness module**: provides built-in profiles for `pi` and `claude`, plus custom config-defined harnesses.
- **Discovery module**: finds candidate session files under configured allowed directories using harness patterns.
- **State module**: reads and writes central export state.
- **Scanner module**: defines a scanner interface and implements the TruffleHog CLI adapter.
- **Export pipeline**: coordinates hashing, state comparison, scanning, copying, and skipped-file handling.
- **Logging module**: writes timestamped skipped-file logs.

## Harness profiles

Built-in harnesses are `pi` and `claude`. The architecture also supports custom harnesses defined in config. Harness definitions include allowed directories and glob patterns.

For built-in harnesses, default patterns are used when `patterns` is omitted. If `patterns` is provided, it replaces the built-in defaults for that harness. `additionalPatterns` always appends extra patterns after either the built-in defaults or the configured `patterns` value.

Discovery must never traverse outside configured allowed roots. Export path calculations use the matching allowed root as the base for relative paths.

V1 treats discovered session files as regular uncompressed files. Patterns should match files that can be scanned directly by the configured scanner. Compressed, encrypted, or container formats are out of scope until the scanner pipeline explicitly supports unpacking or decoding them.

## Export flow

For each `pplish export` run:

1. Load and validate config.
2. Ensure the export directory and `exports/logs` exist.
3. Load central state from `~/.pplish/exports/state.json`, or from the configured export directory equivalent.
4. For each configured harness:
   - Resolve allowed directories.
   - Apply the effective harness patterns from built-in defaults, `patterns`, and `additionalPatterns`.
   - Discover candidate session files only under allowed roots.
   - Hash each source file with SHA-256.
   - Compare the hash to the state entry.
   - Scan when the file is new, changed, previously skipped, or `--force` is set.
   - Skip scanning and copying unchanged previously approved files unless `--force` is set.
   - Copy approved files to `exports/<harness>/<relative-path-from-allowed-root>` by default.
5. Write updated state after processing.
6. If any files were skipped, write a timestamped skipped-file log.

## State

State is stored centrally in the export directory:

```text
~/.pplish/exports/state.json
```

State is keyed by normalized absolute source path. Exported paths are stored relative to the export directory and use this shape:

```json
{
  "version": 1,
  "files": {
    "/absolute/source/session.jsonl": {
      "harness": "pi",
      "allowedRoot": "/absolute/source/root",
      "sourceHash": "sha256...",
      "exportedPath": "pi/session.jsonl",
      "status": "approved",
      "lastScannedAt": "2026-05-22T00:00:00.000Z",
      "scanner": "trufflehog"
    }
  }
}
```

If a source file changes and the new version contains credentials or fails scanning, the old approved exported copy is kept by default. This behavior is controlled by `export.keepPreviousOnScanFailure`, which defaults to `true`.

Stale exports are not pruned by default. If `export.pruneStale` is `true`, files whose source path is no longer discovered under the current allowed configuration are removed from the export directory and marked as pruned in state.

## Export layout

The default layout preserves relative paths:

```text
~/.pplish/exports/<harness>/<relative-path-from-allowed-root>
```

This avoids flattening unrelated files with identical names. If two source files resolve to the same exported path, `pplish` treats it as a collision, skips the later file, and logs the conflict. It must not overwrite silently.

`export.layout` supports two v1 values:

- `preserve-relative-paths`: copy to `<exportDir>/<harness>/<relative-path-from-allowed-root>`.
- `flatten`: copy to `<exportDir>/<harness>/<basename>`.

The default is `preserve-relative-paths`. In either layout, path collisions are skipped and logged instead of overwritten.

## Credential scanning

The scanner module exposes a common interface equivalent to:

```ts
scanFile(path): Promise<ScanResult>
```

The initial implementation is a TruffleHog CLI adapter. It scans one file at a time and returns one of these outcomes:

- `clean`: the file may be copied.
- `credential_detected`: the file is skipped.
- `scanner_error`: handled according to config.

Default scanner failure behavior is fail closed:

```json
{
  "scanner": {
    "type": "trufflehog",
    "failOpen": false
  }
}
```

If `failOpen` is `false` and TruffleHog is missing, crashes, times out, or returns an unrecognized error, the file is skipped and logged. If `failOpen` is `true`, the file may be copied, and the log records that scanning failed.

## Logs

Every export run that skips files writes a timestamped JSON log under:

```text
~/.pplish/exports/logs/<timestamp>.json
```

Default minimal entries include:

```json
{
  "timestamp": "2026-05-22T00:00:00.000Z",
  "harness": "pi",
  "sourcePath": "/absolute/source/session.jsonl",
  "reason": "credential_detected"
}
```

Supported skip reasons include credential detection, scanner error in fail-closed mode, export path collision, unreadable source file, and invalid discovered file state.

When `export.logVerbosity` is `detailed`, entries may include scanner name, scanner exit code, and sanitized non-secret scanner metadata. Logs must never store raw scanner stderr, raw scanner messages, or actual secret values.

## Testing strategy

Tests focus on safety-critical behavior:

- Config loading applies defaults, expands `~`, and blocks invalid configs.
- `init` creates starter config and refuses overwrite unless `--force` is used.
- Discovery only finds files under allowed roots.
- Harness patterns apply correctly for built-in and custom harnesses.
- First export scans all discovered files.
- Later exports skip unchanged previously approved files.
- Changed files are rescanned.
- `--force` rescans all discovered files.
- Clean scanner results cause files to be copied.
- Credential-positive files are skipped and logged.
- Scanner failures fail closed by default.
- Fail-open mode copies files but logs scanner failure.
- Relative paths are preserved by default.
- Export path collisions do not overwrite silently.
- Old approved exports are kept when a changed source fails scanning.
- Stale files are not pruned by default.
