# Export Progress and Empty Allowed List Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Allow harnesses with `allowedList: []` to opt out of discovery, and show export progress only for interactive TTY CLI runs.

**Architecture:** Config validation will allow empty `allowedList` arrays while preserving validation for empty strings and relative paths. Export progress will use an optional UI-agnostic `ProgressReporter` callback interface in `src/exporter.ts`; `src/index.ts` will render a small stdout progress bar only when stdout is an interactive TTY.

**Tech Stack:** TypeScript, Node.js stdout APIs, commander, vitest.

---

## File Structure

- Modify `src/config.ts`: change the Zod schema for `allowedList` from non-empty array to array that may be empty.
- Modify `tests/config.test.ts`: replace the old rejection test for empty allowed lists with an acceptance test.
- Modify `tests/discovery.test.ts`: add coverage that an empty allowed list discovers no files.
- Modify `src/exporter.ts`: add `ProgressReporter`, accept it in `ExportOptions`, call it after discovery and after each discovered file is processed.
- Modify `tests/exporter.test.ts`: add coverage for zero-file export and progress callbacks.
- Modify `src/index.ts`: add an interactive TTY progress bar and pass it only when `process.stdout.isTTY` is true.
- Modify `tests/cli.test.ts`: add CLI coverage proving non-TTY runs do not emit progress output and TTY runs do emit progress output.
- Modify `README.md`: document that empty `allowedList` disables discovery for a harness and that progress appears only in interactive terminals.

---

### Task 1: Allow Empty Allowed Lists in Config and Discovery

**Files:**
- Modify: `src/config.ts`
- Modify: `tests/config.test.ts`
- Modify: `tests/discovery.test.ts`
- Test: `tests/config.test.ts`
- Test: `tests/discovery.test.ts`

- [ ] **Step 1: Write the failing config test**

In `tests/config.test.ts`, replace the existing test named `rejects empty allowed lists` with this acceptance test:

```ts
  it('allows empty allowed lists as harness opt-outs', async () => {
    const dir = makeTempDir();
    const configPath = join(dir, 'config.json');
    writeFileSync(configPath, JSON.stringify({ harnesses: { pi: { allowedList: [] } } }));

    const config = await loadConfig(configPath);

    expect(config.harnesses.pi.allowedList).toEqual([]);
  });
```

Keep the existing `rejects empty allowed dirs` test unchanged; it must continue to reject `allowedList: ['']`.

- [ ] **Step 2: Write the failing discovery test**

In `tests/discovery.test.ts`, inside `describe('discovery and hashing', () => { ... })`, add this test after the `finds matching session files...` test:

```ts
  it('discovers no files for harnesses with empty allowed lists', async () => {
    const root = makeTempDir();
    writeFileSync(join(root, 'session.jsonl'), '{}\n');

    const files = await discoverFiles({ pi: { allowedList: [] } });

    expect(files).toEqual([]);
  });
```

- [ ] **Step 3: Run the focused tests and verify config fails**

Run:

```bash
npm test -- tests/config.test.ts tests/discovery.test.ts
```

Expected result before implementation: `tests/config.test.ts` fails because `allowedList: []` is rejected with a Zod `too_small` issue. The new discovery test may already pass.

- [ ] **Step 4: Implement the schema change**

In `src/config.ts`, change the harness schema from:

```ts
const harnessSchema = z.object({
  allowedList: z.array(nonEmptyString).min(1),
  patterns: z.array(nonEmptyString).min(1).optional(),
  additionalPatterns: z.array(nonEmptyString).optional()
});
```

to:

```ts
const harnessSchema = z.object({
  allowedList: z.array(nonEmptyString),
  patterns: z.array(nonEmptyString).min(1).optional(),
  additionalPatterns: z.array(nonEmptyString).optional()
});
```

Do not change path validation in `loadConfig`; the loop over `harness.allowedList` should simply do nothing when the list is empty.

- [ ] **Step 5: Run focused tests and verify they pass**

Run:

```bash
npm test -- tests/config.test.ts tests/discovery.test.ts
```

Expected: all tests in both files pass.

- [ ] **Step 6: Commit Task 1**

Run:

```bash
git add src/config.ts tests/config.test.ts tests/discovery.test.ts
git commit -m "fix: allow empty harness allowed lists"
```

---

### Task 2: Add Export Progress Reporter Callbacks

**Files:**
- Modify: `src/exporter.ts`
- Modify: `tests/exporter.test.ts`
- Test: `tests/exporter.test.ts`

- [ ] **Step 1: Write failing exporter tests**

In `tests/exporter.test.ts`, inside `describe('exportSessions', () => { ... })`, add these tests after the first `scans and copies a clean file on the first run` test:

```ts
  it('exports zero files when a harness has an empty allowed list', async () => {
    const sourceRoot = makeTempDir();
    const exportDir = makeTempDir();
    await writeSession(sourceRoot, 'session.jsonl', '{"ok":true}\n');
    const testScanner = scanner([]);

    const result = await exportSessions(
      config(sourceRoot, exportDir, { harnesses: { pi: { allowedList: [], patterns: ['**/*.jsonl'] } } }),
      testScanner,
      { force: false }
    );

    expect(result).toMatchObject({ discovered: 0, scanned: 0, copied: 0, skipped: 0 });
    expect(testScanner.calls).toEqual([]);
  });

  it('reports export progress start and one advance per discovered file', async () => {
    const sourceRoot = makeTempDir();
    const exportDir = makeTempDir();
    await writeSession(sourceRoot, 'a.jsonl', 'a\n');
    await writeSession(sourceRoot, 'b.jsonl', 'b\n');
    const events: string[] = [];

    const result = await exportSessions(
      config(sourceRoot, exportDir),
      scanner([
        { status: 'clean', scanner: 'test-scanner' },
        { status: 'credential_detected', scanner: 'test-scanner' }
      ]),
      {
        force: false,
        progress: {
          start(total) {
            events.push(`start:${total}`);
          },
          advance(completed, total) {
            events.push(`advance:${completed}/${total}`);
          },
          finish(finalResult) {
            events.push(`finish:${finalResult.discovered}/${finalResult.copied}/${finalResult.skipped}`);
          }
        }
      }
    );

    expect(result).toMatchObject({ discovered: 2, scanned: 2, copied: 1, skipped: 1 });
    expect(events).toEqual(['start:2', 'advance:1/2', 'advance:2/2', 'finish:2/1/1']);
  });
```

- [ ] **Step 2: Run focused tests and verify type/test failure**

Run:

```bash
npm test -- tests/exporter.test.ts
```

Expected before implementation: TypeScript/Vitest fails because `progress` is not a known `ExportOptions` property, or because callback behavior is missing.

- [ ] **Step 3: Add progress types to `src/exporter.ts`**

In `src/exporter.ts`, replace the current `ExportOptions` interface:

```ts
export interface ExportOptions {
  force: boolean;
}
```

with:

```ts
export interface ProgressReporter {
  start(total: number): void;
  advance(completed: number, total: number): void;
  finish(result: ExportResult): void;
}

export interface ExportOptions {
  force: boolean;
  progress?: ProgressReporter;
}
```

- [ ] **Step 4: Call progress from `exportSessions`**

In `src/exporter.ts`, after this line:

```ts
  const result: ExportResult = { discovered: discovered.length, scanned: 0, copied: 0, skipped: 0 };
```

add:

```ts
  let completed = 0;
  options.progress?.start(discovered.length);

  const advanceProgress = () => {
    completed += 1;
    options.progress?.advance(completed, discovered.length);
  };
```

Then add `advanceProgress();` immediately before each `continue;` inside the `for (const file of discovered)` loop, and immediately after the successful approved copy/state update at the bottom of the loop.

Specifically, every per-file terminal branch must advance exactly once:

```ts
      state.files[file.sourcePath] = stateEntry(file, '', '', 'skipped', now(), 'exporter');
      advanceProgress();
      continue;
```

```ts
      state.files[file.sourcePath] = stateEntry(file, '', targetKey, 'skipped', now(), 'exporter');
      advanceProgress();
      continue;
```

```ts
      state.files[file.sourcePath] = stateEntry(file, '', targetKey, 'skipped', now(), 'exporter');
      advanceProgress();
      continue;
```

```ts
      state.files[file.sourcePath] = stateEntry(file, '', targetKey, 'skipped', now(), 'exporter');
      advanceProgress();
      continue;
```

```ts
    if (unchangedApproved) {
      result.skipped += 1;
      advanceProgress();
      continue;
    }
```

```ts
      state.files[file.sourcePath] = stateEntry(file, sourceHash, targetKey, 'skipped', now(), scan.scanner);
      advanceProgress();
      continue;
```

```ts
        state.files[file.sourcePath] = stateEntry(file, sourceHash, targetKey, 'skipped', now(), scan.scanner);
        advanceProgress();
        continue;
```

```ts
    await copyFile(file.sourcePath, targetPath, previous?.status === 'approved' && previous.exportedPath === targetKey ? false : true);
    result.copied += 1;
    state.files[file.sourcePath] = stateEntry(file, sourceHash, targetKey, 'approved', now(), scan.scanner);
    advanceProgress();
```

After computing `logPath`, replace the final return block:

```ts
  return logPath ? { ...result, logPath } : result;
```

with:

```ts
  const finalResult = logPath ? { ...result, logPath } : result;
  options.progress?.finish(finalResult);
  return finalResult;
```

- [ ] **Step 5: Run focused tests and verify they pass**

Run:

```bash
npm test -- tests/exporter.test.ts
```

Expected: all exporter tests pass.

- [ ] **Step 6: Commit Task 2**

Run:

```bash
git add src/exporter.ts tests/exporter.test.ts
git commit -m "feat: report export progress events"
```

---

### Task 3: Render CLI Progress Only for Interactive TTY Output

**Files:**
- Modify: `src/index.ts`
- Modify: `tests/cli.test.ts`
- Test: `tests/cli.test.ts`

- [ ] **Step 1: Write failing CLI tests**

In `tests/cli.test.ts`, add this import near the top:

```ts
import type { WriteStream } from 'node:tty';
```

Then add these helper functions above `describe('cli', () => {`:

```ts
function setStdoutIsTTY(value: boolean): void {
  Object.defineProperty(process.stdout, 'isTTY', { configurable: true, value });
}

function spyOnStdoutWrite() {
  return vi.spyOn(process.stdout as WriteStream, 'write').mockImplementation(() => true);
}
```

Add these two tests inside `describe('cli', () => { ... })` after the existing export test:

```ts
  it('does not render progress when stdout is not a TTY', async () => {
    setStdoutIsTTY(false);
    const sourceRoot = makeTempDir();
    const exportDir = join(makeTempDir(), 'exports');
    const configPath = join(makeTempDir(), 'config.json');
    writeFileSync(join(sourceRoot, 'session.jsonl'), '{"ok":true}\n', 'utf8');
    writeFileSync(
      configPath,
      JSON.stringify({ exportDir, harnesses: { pi: { allowedList: [sourceRoot], patterns: ['**/*.jsonl'] } } }),
      'utf8'
    );
    const scanFile = vi.fn<Scanner['scanFile']>().mockResolvedValue({ status: 'clean', scanner: 'test-scanner' });
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const stdoutWrite = spyOnStdoutWrite();

    await createCli({ scannerFactory: () => ({ scanFile }) }).parseAsync(['node', 'pplish', 'export', '--config', configPath]);

    expect(stdoutWrite).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalledWith(expect.stringContaining('discovered=1 scanned=1 copied=1 skipped=0'));
  });

  it('renders progress when stdout is a TTY', async () => {
    setStdoutIsTTY(true);
    const sourceRoot = makeTempDir();
    const exportDir = join(makeTempDir(), 'exports');
    const configPath = join(makeTempDir(), 'config.json');
    writeFileSync(join(sourceRoot, 'session.jsonl'), '{"ok":true}\n', 'utf8');
    writeFileSync(
      configPath,
      JSON.stringify({ exportDir, harnesses: { pi: { allowedList: [sourceRoot], patterns: ['**/*.jsonl'] } } }),
      'utf8'
    );
    const scanFile = vi.fn<Scanner['scanFile']>().mockResolvedValue({ status: 'clean', scanner: 'test-scanner' });
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const stdoutWrite = spyOnStdoutWrite();

    await createCli({ scannerFactory: () => ({ scanFile }) }).parseAsync(['node', 'pplish', 'export', '--config', configPath]);

    expect(stdoutWrite).toHaveBeenCalledWith(expect.stringContaining('Exporting ['));
    expect(stdoutWrite).toHaveBeenCalledWith('\n');
    expect(log).toHaveBeenCalledWith(expect.stringContaining('discovered=1 scanned=1 copied=1 skipped=0'));
  });
```

- [ ] **Step 2: Run focused tests and verify TTY progress test fails**

Run:

```bash
npm test -- tests/cli.test.ts
```

Expected before implementation: the TTY progress test fails because `process.stdout.write` is not called with a progress bar.

- [ ] **Step 3: Import `ProgressReporter` in `src/index.ts`**

Change this import:

```ts
import { exportSessions } from './exporter.js';
```

to:

```ts
import { exportSessions, type ProgressReporter } from './exporter.js';
```

- [ ] **Step 4: Add the progress-bar factory to `src/index.ts`**

Add this function above `export function createCli(...)`:

```ts
function createTTYProgressReporter(): ProgressReporter | undefined {
  if (!process.stdout.isTTY) {
    return undefined;
  }

  const barWidth = 20;
  const render = (completed: number, total: number) => {
    if (total === 0) {
      process.stdout.write('\rExporting [--------------------] 0/0');
      return;
    }

    const filled = Math.floor((completed / total) * barWidth);
    const empty = barWidth - filled;
    process.stdout.write(`\rExporting [${'#'.repeat(filled)}${'-'.repeat(empty)}] ${completed}/${total}`);
  };

  return {
    start(total) {
      render(0, total);
    },
    advance(completed, total) {
      render(completed, total);
    },
    finish() {
      process.stdout.write('\n');
    }
  };
}
```

- [ ] **Step 5: Pass progress to `exportSessions` in `src/index.ts`**

In the export action, replace:

```ts
      const result = await exportSessions(config, scanner, { force: options.force });
```

with:

```ts
      const result = await exportSessions(config, scanner, { force: options.force, progress: createTTYProgressReporter() });
```

- [ ] **Step 6: Run focused CLI tests and verify they pass**

Run:

```bash
npm test -- tests/cli.test.ts
```

Expected: all CLI tests pass. The non-TTY test should observe no direct stdout progress writes. The TTY test should observe progress writes and a final newline before the normal summary.

- [ ] **Step 7: Commit Task 3**

Run:

```bash
git add src/index.ts tests/cli.test.ts
git commit -m "feat: show export progress in TTY"
```

---

### Task 4: Update Documentation and Run Full Verification

**Files:**
- Modify: `README.md`
- Test: full test and build suite

- [ ] **Step 1: Update README behavior docs**

In `README.md`, after this paragraph:

```md
`pplish export` validates config, discovers configured session files, scans new or changed files for credentials, and copies approved files to `~/.pplish/exports` by default.
```

add:

```md
When run in an interactive terminal, `pplish export` shows a progress bar while processing discovered files. Non-interactive runs, such as redirected output or CI logs, keep the plain one-line summary.
```

In the `Safety defaults` list, after:

```md
- Discovery only searches configured allowed directories.
```

add:

```md
- A harness with `allowedList: []` intentionally discovers no files for that harness.
```

- [ ] **Step 2: Run the full test suite**

Run:

```bash
npm test
```

Expected: all tests pass.

- [ ] **Step 3: Run the TypeScript build**

Run:

```bash
npm run build
```

Expected: TypeScript compilation succeeds with no errors.

- [ ] **Step 4: Inspect git diff**

Run:

```bash
git diff --stat HEAD
```

Expected: only `README.md` is uncommitted after Tasks 1-3 commits. If any implementation files are still uncommitted, review them and include them in the final commit only if they are intentional.

- [ ] **Step 5: Commit Task 4**

Run:

```bash
git add README.md
git commit -m "docs: document export progress behavior"
```

---

## Self-Review

- Spec requirement “empty `allowedList` means discover nothing and do not throw” is covered by Task 1 config/discovery tests and Task 2 exporter zero-file test.
- Spec requirement “progress only when stdout is interactive TTY” is covered by Task 3 CLI tests and implementation.
- Spec requirement “exporter remains UI-agnostic” is covered by Task 2 `ProgressReporter` callbacks and Task 3 CLI-owned renderer.
- Spec requirement “plain summary preserved for non-TTY” is covered by Task 3 non-TTY CLI test.
- Documentation updates are covered by Task 4.
