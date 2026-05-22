# Export Progress and Empty Allowed List Design

## Goals

1. If a harness config has `allowedList: []`, treat it as an intentional opt-out for that harness. Do not reject the config and do not discover files for that harness.
2. Show progress for `pplish export` only when stdout is an interactive TTY.

## Non-goals

- Do not change the meaning of empty strings inside `allowedList`; they remain invalid.
- Do not show progress in non-interactive output, tests, pipes, or redirected output.
- Do not add a progress-bar dependency unless the in-project implementation proves insufficient.

## Empty Allowed List Behavior

The config schema will allow `allowedList` to be an empty array. Validation will continue to reject empty path strings when entries are present, and it will continue to reject relative allowed-list entries.

Discovery already iterates each configured root. With an empty `allowedList`, that loop has no iterations, so the harness contributes zero discovered files. This is the desired behavior and should not require special-case discovery logic beyond tests documenting it.

## Export Progress Behavior

The export core should remain independent of terminal UI. `exportSessions` will accept an optional progress reporter/callback interface. The exporter will call it when discovery completes and once for each discovered file after that file reaches a terminal per-file outcome such as copied, skipped, unchanged, or collision-skipped.

The CLI will decide whether to render progress. It will create and pass a terminal progress reporter only when `process.stdout.isTTY` is true. Non-TTY export runs will keep the current plain final summary output.

The progress total is the number of discovered files. If discovery finds zero files, the progress reporter should handle that gracefully and avoid misleading output.

## Terminal Rendering

The progress bar can be a small built-in renderer that writes to stdout using carriage returns. It should avoid noisy multi-line output during normal operation and should finish cleanly before the final summary line is printed.

A simple display is sufficient, for example:

```text
Exporting [##########----------] 5/10
```

## Testing

Add or update tests for:

- Loading config with `allowedList: []` succeeds.
- Empty allowed lists do not discover files.
- Export with empty allowed lists returns zero discovered/scanned/copied/skipped files.
- Progress callbacks, if exposed from the exporter, are called with the expected total and advancement count.
- CLI behavior remains stable in non-TTY tests.

## Risks and Mitigations

- **Risk:** Progress rendering pollutes non-interactive output.
  - **Mitigation:** Gate rendering behind `process.stdout.isTTY` in the CLI.
- **Risk:** Exporter becomes coupled to terminal behavior.
  - **Mitigation:** Use an optional progress reporter interface rather than direct stdout writes in `exportSessions`.
- **Risk:** Empty allowed lists hide accidental misconfiguration.
  - **Mitigation:** This behavior is intentional per user request; empty strings and relative paths remain validation errors.
