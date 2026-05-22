# pplish CLI Export Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a TypeScript CLI named `pplish` that initializes config and safely exports approved agent session files after credential scanning.

**Architecture:** Implement a small modular Node.js CLI. The CLI layer delegates to config, discovery, state, scanner, logging, and export pipeline modules. Tests drive each safety decision before implementation.

**Tech Stack:** Node.js, TypeScript, Commander, Zod, fast-glob, Vitest, tsx, npm.

---

## File Structure

- `package.json` — npm package metadata, CLI bin, dependencies, scripts.
- `tsconfig.json` — TypeScript configuration.
- `vitest.config.ts` — Vitest configuration.
- `src/index.ts` — CLI entrypoint and command wiring.
- `src/types.ts` — shared config, state, scanner, and log types.
- `src/paths.ts` — home expansion, path normalization, mkdir helpers.
- `src/config.ts` — config loading, defaults, validation, starter config.
- `src/harnesses.ts` — built-in harness defaults and effective pattern resolution.
- `src/discovery.ts` — allowed-root discovery with glob patterns.
- `src/hash.ts` — SHA-256 file hashing.
- `src/state.ts` — central `state.json` read/write/update helpers.
- `src/logging.ts` — timestamped skipped-file JSON logs.
- `src/scanner.ts` — scanner interface and TruffleHog CLI adapter.
- `src/exporter.ts` — export workflow orchestration.
- `tests/*.test.ts` — unit and pipeline tests.
- `README.md` — usage and config documentation.

## Task 1: Project scaffold and test harness

**Files:**
- Create: `package.json`
- Create: `tsconfig.json`
- Create: `vitest.config.ts`
- Create: `src/types.ts`
- Create: `src/index.ts`
- Create: `tests/smoke.test.ts`

- [ ] **Step 1: Write the failing smoke test**

Create `tests/smoke.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { createCli } from '../src/index.js';

describe('CLI module', () => {
  it('creates a pplish command', () => {
    const cli = createCli();
    expect(cli.name()).toBe('pplish');
  });
});
```

- [ ] **Step 2: Add project files with minimal implementation**

Create `package.json`:

```json
{
  "name": "pplish",
  "version": "0.1.0",
  "type": "module",
  "bin": {
    "pplish": "dist/index.js"
  },
  "scripts": {
    "build": "tsc -p tsconfig.json",
    "test": "vitest run",
    "test:watch": "vitest",
    "dev": "tsx src/index.ts"
  },
  "dependencies": {
    "commander": "^12.1.0",
    "fast-glob": "^3.3.2",
    "zod": "^3.23.8"
  },
  "devDependencies": {
    "@types/node": "^22.10.0",
    "tsx": "^4.19.2",
    "typescript": "^5.7.2",
    "vitest": "^2.1.8"
  }
}
```

Create `tsconfig.json`:

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "NodeNext",
    "moduleResolution": "NodeNext",
    "strict": true,
    "esModuleInterop": true,
    "skipLibCheck": true,
    "outDir": "dist",
    "rootDir": ".",
    "types": ["node", "vitest"]
  },
  "include": ["src/**/*.ts", "tests/**/*.ts", "vitest.config.ts"]
}
```

Create `vitest.config.ts`:

```ts
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    restoreMocks: true
  }
});
```

Create `src/types.ts`:

```ts
export type HarnessName = string;

export type ExportLayout = 'preserve-relative-paths' | 'flatten';
export type LogVerbosity = 'minimal' | 'detailed';
export type FileStatus = 'approved' | 'skipped' | 'pruned';
export type ScanStatus = 'clean' | 'credential_detected' | 'scanner_error';

export interface HarnessConfig {
  allowedList: string[];
  patterns?: string[];
  additionalPatterns?: string[];
}

export interface PplishConfig {
  exportDir: string;
  scanner: {
    type: 'trufflehog';
    failOpen: boolean;
    timeoutMs: number;
  };
  export: {
    layout: ExportLayout;
    pruneStale: boolean;
    keepPreviousOnScanFailure: boolean;
    logVerbosity: LogVerbosity;
  };
  harnesses: Record<HarnessName, HarnessConfig>;
}

export interface StateFileEntry {
  harness: string;
  allowedRoot: string;
  sourceHash: string;
  exportedPath: string;
  status: FileStatus;
  lastScannedAt: string;
  scanner: string;
}

export interface StateFile {
  version: 1;
  files: Record<string, StateFileEntry>;
}

export interface DiscoveredFile {
  harness: string;
  sourcePath: string;
  allowedRoot: string;
  relativePath: string;
}

export interface ScanResult {
  status: ScanStatus;
  scanner: string;
  exitCode?: number;
  message?: string;
}

export interface Scanner {
  scanFile(path: string): Promise<ScanResult>;
}

export type SkipReason =
  | 'credential_detected'
  | 'scanner_error'
  | 'export_path_collision'
  | 'unreadable_source'
  | 'invalid_discovered_file_state';

export interface SkipLogEntry {
  timestamp: string;
  harness: string;
  sourcePath: string;
  reason: SkipReason;
  scanner?: string;
  exitCode?: number;
  message?: string;
}
```

Create `src/index.ts`:

```ts
#!/usr/bin/env node
import { Command } from 'commander';

export function createCli(): Command {
  const program = new Command();
  program.name('pplish').description('Export approved agent session files').version('0.1.0');
  return program;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  await createCli().parseAsync(process.argv);
}
```

- [ ] **Step 3: Install dependencies**

Run: `npm install`

Expected: `package-lock.json` is created and install exits with code 0.

- [ ] **Step 4: Run the smoke test**

Run: `npm test -- tests/smoke.test.ts`

Expected: PASS, 1 test passes.

- [ ] **Step 5: Commit**

```bash
git add package.json package-lock.json tsconfig.json vitest.config.ts src tests
git commit -m "chore: scaffold TypeScript CLI project"
```

## Task 2: Path and config module

**Files:**
- Create: `src/paths.ts`
- Create: `src/config.ts`
- Create: `tests/config.test.ts`

- [ ] **Step 1: Write failing config tests**

Create `tests/config.test.ts`:

```ts
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadConfig, starterConfigJson, writeStarterConfig } from '../src/config.js';
import { expandHome } from '../src/paths.js';

describe('paths', () => {
  it('expands tilde paths', () => {
    expect(expandHome('~/.pplish/config.json')).toContain('.pplish/config.json');
  });
});

describe('config', () => {
  it('loads defaults and validates config', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'pplish-config-'));
    const configPath = path.join(dir, 'config.json');
    await writeFile(configPath, JSON.stringify({ harnesses: { pi: { allowedList: [dir] } } }));

    const config = await loadConfig(configPath);

    expect(config.exportDir).toBe(expandHome('~/.pplish/exports'));
    expect(config.scanner.failOpen).toBe(false);
    expect(config.scanner.timeoutMs).toBe(30000);
    expect(config.export.layout).toBe('preserve-relative-paths');
    expect(config.harnesses.pi.allowedList).toEqual([dir]);
  });

  it('rejects relative allowed directories', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'pplish-config-'));
    const configPath = path.join(dir, 'config.json');
    await writeFile(configPath, JSON.stringify({ harnesses: { pi: { allowedList: ['relative/path'] } } }));

    await expect(loadConfig(configPath)).rejects.toThrow('allowedList entries must be absolute or start with ~');
  });

  it('writes starter config and refuses overwrite unless forced', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'pplish-config-'));
    const configPath = path.join(dir, 'config.json');

    await writeStarterConfig(configPath, false);
    await expect(writeStarterConfig(configPath, false)).rejects.toThrow('already exists');
    await writeStarterConfig(configPath, true);

    const text = await readFile(configPath, 'utf8');
    expect(text).toBe(starterConfigJson());
  });
});
```

- [ ] **Step 2: Run tests to verify failure**

Run: `npm test -- tests/config.test.ts`

Expected: FAIL because `src/config.ts` and `src/paths.ts` do not exist.

- [ ] **Step 3: Implement paths and config**

Create `src/paths.ts`:

```ts
import { mkdir } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

export function expandHome(input: string): string {
  if (input === '~') return os.homedir();
  if (input.startsWith('~/')) return path.join(os.homedir(), input.slice(2));
  return input;
}

export function normalizeAbsolute(input: string): string {
  return path.resolve(expandHome(input));
}

export function isExpandableAbsolute(input: string): boolean {
  return input.startsWith('~/') || input === '~' || path.isAbsolute(input);
}

export async function ensureDir(dir: string): Promise<void> {
  await mkdir(dir, { recursive: true });
}
```

Create `src/config.ts`:

```ts
import { constants } from 'node:fs';
import { access, mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import type { PplishConfig } from './types.js';
import { expandHome, isExpandableAbsolute, normalizeAbsolute } from './paths.js';

const harnessSchema = z.object({
  allowedList: z.array(z.string()).min(1),
  patterns: z.array(z.string()).min(1).optional(),
  additionalPatterns: z.array(z.string()).optional()
});

const rawConfigSchema = z.object({
  exportDir: z.string().default('~/.pplish/exports'),
  scanner: z.object({
    type: z.literal('trufflehog').default('trufflehog'),
    failOpen: z.boolean().default(false),
    timeoutMs: z.number().int().positive().default(30000)
  }).default({}),
  export: z.object({
    layout: z.enum(['preserve-relative-paths', 'flatten']).default('preserve-relative-paths'),
    pruneStale: z.boolean().default(false),
    keepPreviousOnScanFailure: z.boolean().default(true),
    logVerbosity: z.enum(['minimal', 'detailed']).default('minimal')
  }).default({}),
  harnesses: z.record(harnessSchema).refine((value) => Object.keys(value).length > 0, 'at least one harness is required')
});

export function defaultConfigPath(): string {
  return expandHome('~/.pplish/config.json');
}

export function starterConfigJson(): string {
  return `${JSON.stringify({
    exportDir: '~/.pplish/exports',
    scanner: { type: 'trufflehog', failOpen: false, timeoutMs: 30000 },
    export: {
      layout: 'preserve-relative-paths',
      pruneStale: false,
      keepPreviousOnScanFailure: true,
      logVerbosity: 'minimal'
    },
    harnesses: {
      pi: { allowedList: ['~/.pi/agent/sessions'], additionalPatterns: [] },
      claude: { allowedList: ['~/.claude/projects'], additionalPatterns: [] },
      customHarness: { allowedList: ['/absolute/path/to/sessions'], patterns: ['**/*.json', '**/*.jsonl'], additionalPatterns: [] }
    }
  }, null, 2)}\n`;
}

export async function writeStarterConfig(configPath = defaultConfigPath(), force = false): Promise<void> {
  const resolved = normalizeAbsolute(configPath);
  try {
    await access(resolved, constants.F_OK);
    if (!force) throw new Error(`Config already exists at ${resolved}; pass --force to overwrite`);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
  await mkdir(path.dirname(resolved), { recursive: true });
  await writeFile(resolved, starterConfigJson(), 'utf8');
}

export async function loadConfig(configPath = defaultConfigPath()): Promise<PplishConfig> {
  const rawText = await readFile(normalizeAbsolute(configPath), 'utf8');
  const parsed = rawConfigSchema.parse(JSON.parse(rawText));

  for (const [name, harness] of Object.entries(parsed.harnesses)) {
    for (const entry of harness.allowedList) {
      if (!isExpandableAbsolute(entry)) {
        throw new Error(`Harness ${name} allowedList entries must be absolute or start with ~: ${entry}`);
      }
    }
  }

  const exportDir = normalizeAbsolute(parsed.exportDir);
  await mkdir(exportDir, { recursive: true });
  await access(exportDir, constants.W_OK);

  return {
    ...parsed,
    exportDir,
    harnesses: Object.fromEntries(Object.entries(parsed.harnesses).map(([name, harness]) => [name, {
      ...harness,
      allowedList: harness.allowedList.map(normalizeAbsolute)
    }]))
  };
}
```

- [ ] **Step 4: Run config tests**

Run: `npm test -- tests/config.test.ts`

Expected: PASS.

- [ ] **Step 5: Run typecheck/build**

Run: `npm run build`

Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add src/paths.ts src/config.ts tests/config.test.ts
git commit -m "feat: add config loading and starter config"
```

## Task 3: Harness pattern resolution, discovery, and hashing

**Files:**
- Create: `src/harnesses.ts`
- Create: `src/discovery.ts`
- Create: `src/hash.ts`
- Create: `tests/discovery.test.ts`

- [ ] **Step 1: Write failing discovery tests**

Create `tests/discovery.test.ts`:

```ts
import { mkdir, writeFile } from 'node:fs/promises';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { discoverFiles } from '../src/discovery.js';
import { effectivePatterns } from '../src/harnesses.js';
import { sha256File } from '../src/hash.js';

describe('harness patterns', () => {
  it('uses built-in defaults plus additional patterns', () => {
    expect(effectivePatterns('pi', { allowedList: ['/tmp/root'], additionalPatterns: ['archive/**/*.jsonl'] }))
      .toEqual(['**/*.jsonl', 'archive/**/*.jsonl']);
  });

  it('replaces built-in defaults when patterns is provided', () => {
    expect(effectivePatterns('claude', { allowedList: ['/tmp/root'], patterns: ['**/*.ndjson'] }))
      .toEqual(['**/*.ndjson']);
  });
});

describe('discovery', () => {
  it('discovers matching files under allowed roots', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'pplish-discovery-'));
    await mkdir(path.join(root, 'nested'), { recursive: true });
    await writeFile(path.join(root, 'nested', 'session.jsonl'), '{}\n');
    await writeFile(path.join(root, 'ignore.txt'), 'no');

    const files = await discoverFiles({ pi: { allowedList: [root] } });

    expect(files).toEqual([{
      harness: 'pi',
      sourcePath: path.join(root, 'nested', 'session.jsonl'),
      allowedRoot: root,
      relativePath: path.join('nested', 'session.jsonl')
    }]);
  });

  it('hashes file contents with sha256', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'pplish-hash-'));
    const file = path.join(root, 'a.txt');
    await writeFile(file, 'abc');

    expect(await sha256File(file)).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });
});
```

- [ ] **Step 2: Run tests to verify failure**

Run: `npm test -- tests/discovery.test.ts`

Expected: FAIL because modules do not exist.

- [ ] **Step 3: Implement harnesses, discovery, and hashing**

Create `src/harnesses.ts`:

```ts
import type { HarnessConfig } from './types.js';

const BUILT_IN_PATTERNS: Record<string, string[]> = {
  pi: ['**/*.jsonl'],
  claude: ['**/*.jsonl']
};

export function effectivePatterns(harnessName: string, config: HarnessConfig): string[] {
  const base = config.patterns ?? BUILT_IN_PATTERNS[harnessName] ?? ['**/*.json', '**/*.jsonl'];
  return [...base, ...(config.additionalPatterns ?? [])];
}
```

Create `src/discovery.ts`:

```ts
import path from 'node:path';
import fg from 'fast-glob';
import type { DiscoveredFile, HarnessConfig } from './types.js';
import { effectivePatterns } from './harnesses.js';

export async function discoverFiles(harnesses: Record<string, HarnessConfig>): Promise<DiscoveredFile[]> {
  const discovered: DiscoveredFile[] = [];
  for (const [harness, config] of Object.entries(harnesses)) {
    const patterns = effectivePatterns(harness, config);
    for (const allowedRoot of config.allowedList) {
      const matches = await fg(patterns, {
        cwd: allowedRoot,
        onlyFiles: true,
        absolute: false,
        dot: true,
        unique: true,
        followSymbolicLinks: false
      });
      for (const relative of matches.sort()) {
        discovered.push({
          harness,
          sourcePath: path.resolve(allowedRoot, relative),
          allowedRoot,
          relativePath: relative
        });
      }
    }
  }
  return discovered;
}
```

Create `src/hash.ts`:

```ts
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';

export async function sha256File(filePath: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = createHash('sha256');
    const stream = createReadStream(filePath);
    stream.on('error', reject);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('hex')));
  });
}
```

- [ ] **Step 4: Run discovery tests**

Run: `npm test -- tests/discovery.test.ts`

Expected: PASS.

- [ ] **Step 5: Run full test suite and build**

Run: `npm test && npm run build`

Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add src/harnesses.ts src/discovery.ts src/hash.ts tests/discovery.test.ts
git commit -m "feat: discover harness session files"
```

## Task 4: State and skipped-file logging

**Files:**
- Create: `src/state.ts`
- Create: `src/logging.ts`
- Create: `tests/state-logging.test.ts`

- [ ] **Step 1: Write failing state and logging tests**

Create `tests/state-logging.test.ts`:

```ts
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { appendSkipLog } from '../src/logging.js';
import { loadState, saveState, statePathForExportDir } from '../src/state.js';

describe('state', () => {
  it('loads empty state when state file is missing and saves state', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'pplish-state-'));
    const state = await loadState(dir);
    expect(state).toEqual({ version: 1, files: {} });

    state.files['/source.jsonl'] = {
      harness: 'pi',
      allowedRoot: '/root',
      sourceHash: 'abc',
      exportedPath: 'pi/source.jsonl',
      status: 'approved',
      lastScannedAt: '2026-05-22T00:00:00.000Z',
      scanner: 'trufflehog'
    };
    await saveState(dir, state);

    expect(JSON.parse(await readFile(statePathForExportDir(dir), 'utf8'))).toEqual(state);
  });
});

describe('logging', () => {
  it('writes timestamped skip log when entries exist', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'pplish-log-'));
    const written = await appendSkipLog(dir, [{
      timestamp: '2026-05-22T00:00:00.000Z',
      harness: 'pi',
      sourcePath: '/source.jsonl',
      reason: 'credential_detected'
    }], '2026-05-22T00-00-00-000Z');

    expect(written).toBe(path.join(dir, 'logs', '2026-05-22T00-00-00-000Z.json'));
    expect(JSON.parse(await readFile(written!, 'utf8'))).toEqual({ entries: [{
      timestamp: '2026-05-22T00:00:00.000Z',
      harness: 'pi',
      sourcePath: '/source.jsonl',
      reason: 'credential_detected'
    }] });
  });
});
```

- [ ] **Step 2: Run tests to verify failure**

Run: `npm test -- tests/state-logging.test.ts`

Expected: FAIL because modules do not exist.

- [ ] **Step 3: Implement state and logging**

Create `src/state.ts`:

```ts
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { StateFile } from './types.js';
import { ensureDir } from './paths.js';

export function emptyState(): StateFile {
  return { version: 1, files: {} };
}

export function statePathForExportDir(exportDir: string): string {
  return path.join(exportDir, 'state.json');
}

export async function loadState(exportDir: string): Promise<StateFile> {
  try {
    const parsed = JSON.parse(await readFile(statePathForExportDir(exportDir), 'utf8')) as StateFile;
    if (parsed.version !== 1 || typeof parsed.files !== 'object' || parsed.files === null) {
      throw new Error('Unsupported or invalid state file');
    }
    return parsed;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return emptyState();
    throw error;
  }
}

export async function saveState(exportDir: string, state: StateFile): Promise<void> {
  await ensureDir(exportDir);
  await writeFile(statePathForExportDir(exportDir), `${JSON.stringify(state, null, 2)}\n`, 'utf8');
}
```

Create `src/logging.ts`:

```ts
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { SkipLogEntry } from './types.js';
import { ensureDir } from './paths.js';

function safeTimestamp(input: string): string {
  return input.replace(/[:.]/g, '-');
}

export async function appendSkipLog(exportDir: string, entries: SkipLogEntry[], timestamp = safeTimestamp(new Date().toISOString())): Promise<string | undefined> {
  if (entries.length === 0) return undefined;
  const logDir = path.join(exportDir, 'logs');
  await ensureDir(logDir);
  const filePath = path.join(logDir, `${timestamp}.json`);
  await writeFile(filePath, `${JSON.stringify({ entries }, null, 2)}\n`, 'utf8');
  return filePath;
}
```

- [ ] **Step 4: Run state/logging tests**

Run: `npm test -- tests/state-logging.test.ts`

Expected: PASS.

- [ ] **Step 5: Run full test suite and build**

Run: `npm test && npm run build`

Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add src/state.ts src/logging.ts tests/state-logging.test.ts
git commit -m "feat: add export state and skip logs"
```

## Task 5: Scanner interface and TruffleHog adapter

**Files:**
- Create: `src/scanner.ts`
- Create: `tests/scanner.test.ts`

- [ ] **Step 1: Write failing scanner tests**

Create `tests/scanner.test.ts`:

```ts
import { describe, expect, it, vi } from 'vitest';
import { createTruffleHogScanner } from '../src/scanner.js';

describe('TruffleHog scanner adapter', () => {
  it('returns clean for exit code 0 with no findings', async () => {
    const scanner = createTruffleHogScanner(async () => ({ code: 0, stdout: '', stderr: '' }));
    await expect(scanner.scanFile('/tmp/session.jsonl')).resolves.toEqual({ status: 'clean', scanner: 'trufflehog', exitCode: 0 });
  });

  it('returns credential_detected when JSON output contains a finding', async () => {
    const scanner = createTruffleHogScanner(async () => ({ code: 0, stdout: '{"DetectorName":"GitHub"}\n', stderr: '' }));
    await expect(scanner.scanFile('/tmp/session.jsonl')).resolves.toEqual({ status: 'credential_detected', scanner: 'trufflehog', exitCode: 0 });
  });

  it('returns scanner_error when runner throws', async () => {
    const scanner = createTruffleHogScanner(async () => { throw new Error('missing binary'); });
    const result = await scanner.scanFile('/tmp/session.jsonl');
    expect(result.status).toBe('scanner_error');
    expect(result.message).toBe('trufflehog scanner failed');
  });

  it('passes the file path to the runner', async () => {
    const runner = vi.fn(async () => ({ code: 0, stdout: '', stderr: '' }));
    const scanner = createTruffleHogScanner(runner);
    await scanner.scanFile('/tmp/session.jsonl');
    expect(runner).toHaveBeenCalledWith('/tmp/session.jsonl');
  });
});
```

- [ ] **Step 2: Run tests to verify failure**

Run: `npm test -- tests/scanner.test.ts`

Expected: FAIL because `src/scanner.ts` does not exist.

- [ ] **Step 3: Implement scanner adapter**

Create `src/scanner.ts`:

```ts
import { spawn } from 'node:child_process';
import type { Scanner, ScanResult } from './types.js';

interface RunnerResult {
  code: number | null;
  stdout: string;
  stderr: string;
}

export type TruffleHogRunner = (filePath: string) => Promise<RunnerResult>;

export function defaultTruffleHogRunner(timeoutMs: number): TruffleHogRunner {
  return (filePath: string) => new Promise((resolve, reject) => {
    const child = spawn('trufflehog', ['filesystem', '--json', '--no-update', filePath], { stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      child.kill('SIGTERM');
      reject(new Error(`trufflehog timed out after ${timeoutMs}ms`));
    }, timeoutMs);
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk) => { stdout += chunk; });
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.on('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ code, stdout, stderr });
    });
  });
}

function scannerErrorMessage(exitCode?: number | null): string {
  return typeof exitCode === 'number'
    ? `trufflehog scanner failed with exit code ${exitCode}`
    : 'trufflehog scanner failed';
}

function hasJsonFinding(stdout: string): boolean {
  return stdout.split('\n').some((line) => {
    const trimmed = line.trim();
    if (!trimmed) return false;
    try {
      const parsed = JSON.parse(trimmed) as Record<string, unknown>;
      return Object.keys(parsed).length > 0;
    } catch {
      return trimmed.length > 0;
    }
  });
}

export function createTruffleHogScanner(runner: TruffleHogRunner): Scanner {
  return {
    async scanFile(filePath: string): Promise<ScanResult> {
      try {
        const result = await runner(filePath);
        if (hasJsonFinding(result.stdout)) {
          return { status: 'credential_detected', scanner: 'trufflehog', exitCode: result.code ?? undefined };
        }
        if (result.code === 0) {
          return { status: 'clean', scanner: 'trufflehog', exitCode: 0 };
        }
        return { status: 'scanner_error', scanner: 'trufflehog', exitCode: result.code ?? undefined, message: scannerErrorMessage(result.code) };
      } catch {
        return { status: 'scanner_error', scanner: 'trufflehog', message: scannerErrorMessage() };
      }
    }
  };
}
```

- [ ] **Step 4: Run scanner tests**

Run: `npm test -- tests/scanner.test.ts`

Expected: PASS.

- [ ] **Step 5: Run full test suite and build**

Run: `npm test && npm run build`

Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add src/scanner.ts tests/scanner.test.ts
git commit -m "feat: add trufflehog scanner adapter"
```

## Task 6: Export pipeline

**Files:**
- Create: `src/exporter.ts`
- Create: `tests/exporter.test.ts`

- [ ] **Step 1: Write failing export pipeline tests**

Create `tests/exporter.test.ts`:

```ts
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { exportSessions } from '../src/exporter.js';
import type { PplishConfig, Scanner } from '../src/types.js';

function config(root: string, exportDir: string, overrides: Partial<PplishConfig> = {}): PplishConfig {
  return {
    exportDir,
    scanner: { type: 'trufflehog', failOpen: false, timeoutMs: 30000 },
    export: { layout: 'preserve-relative-paths', pruneStale: false, keepPreviousOnScanFailure: true, logVerbosity: 'minimal' },
    harnesses: { pi: { allowedList: [root] } },
    ...overrides
  };
}

function scanner(status: 'clean' | 'credential_detected' | 'scanner_error'): Scanner {
  return { scanFile: async () => ({ status, scanner: 'trufflehog', message: status }) };
}

describe('exportSessions', () => {
  it('scans and copies clean files on first run', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'pplish-source-'));
    const exportDir = await mkdtemp(path.join(tmpdir(), 'pplish-export-'));
    await mkdir(path.join(root, 'nested'));
    await writeFile(path.join(root, 'nested', 'session.jsonl'), '{"ok":true}\n');

    const result = await exportSessions(config(root, exportDir), scanner('clean'), { force: false });

    expect(result.copied).toBe(1);
    expect(await readFile(path.join(exportDir, 'pi', 'nested', 'session.jsonl'), 'utf8')).toBe('{"ok":true}\n');
  });

  it('skips and logs credential-positive files', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'pplish-source-'));
    const exportDir = await mkdtemp(path.join(tmpdir(), 'pplish-export-'));
    await writeFile(path.join(root, 'session.jsonl'), 'secret\n');

    const result = await exportSessions(config(root, exportDir), scanner('credential_detected'), { force: false });

    expect(result.skipped).toBe(1);
    expect(result.logPath).toContain(path.join(exportDir, 'logs'));
  });

  it('does not rescan unchanged approved files unless forced', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'pplish-source-'));
    const exportDir = await mkdtemp(path.join(tmpdir(), 'pplish-export-'));
    await writeFile(path.join(root, 'session.jsonl'), 'safe\n');
    let scans = 0;
    const countingScanner: Scanner = { scanFile: async () => { scans += 1; return { status: 'clean', scanner: 'trufflehog' }; } };

    await exportSessions(config(root, exportDir), countingScanner, { force: false });
    await exportSessions(config(root, exportDir), countingScanner, { force: false });
    await exportSessions(config(root, exportDir), countingScanner, { force: true });

    expect(scans).toBe(2);
  });

  it('fail-open copies scanner-error files and logs the failure', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'pplish-source-'));
    const exportDir = await mkdtemp(path.join(tmpdir(), 'pplish-export-'));
    await writeFile(path.join(root, 'session.jsonl'), 'content\n');
    const cfg = config(root, exportDir, { scanner: { type: 'trufflehog', failOpen: true, timeoutMs: 30000 } });

    const result = await exportSessions(cfg, scanner('scanner_error'), { force: false });

    expect(result.copied).toBe(1);
    expect(result.skipped).toBe(0);
    expect(result.logPath).toContain(path.join(exportDir, 'logs'));
  });

  it('skips export path collisions instead of overwriting', async () => {
    const rootA = await mkdtemp(path.join(tmpdir(), 'pplish-source-a-'));
    const rootB = await mkdtemp(path.join(tmpdir(), 'pplish-source-b-'));
    const exportDir = await mkdtemp(path.join(tmpdir(), 'pplish-export-'));
    await writeFile(path.join(rootA, 'same.jsonl'), 'a\n');
    await writeFile(path.join(rootB, 'same.jsonl'), 'b\n');
    const cfg = config(rootA, exportDir, { export: { layout: 'flatten', pruneStale: false, keepPreviousOnScanFailure: true, logVerbosity: 'minimal' }, harnesses: { pi: { allowedList: [rootA, rootB] } } });

    const result = await exportSessions(cfg, scanner('clean'), { force: false });

    expect(result.copied).toBe(1);
    expect(result.skipped).toBe(1);
    expect(await readFile(path.join(exportDir, 'pi', 'same.jsonl'), 'utf8')).toBe('a\n');
  });
});
```

- [ ] **Step 2: Run tests to verify failure**

Run: `npm test -- tests/exporter.test.ts`

Expected: FAIL because `src/exporter.ts` does not exist.

- [ ] **Step 3: Implement export pipeline**

Create `src/exporter.ts`:

```ts
import { copyFile, mkdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { discoverFiles } from './discovery.js';
import { sha256File } from './hash.js';
import { appendSkipLog } from './logging.js';
import { loadState, saveState } from './state.js';
import type { DiscoveredFile, PplishConfig, Scanner, SkipLogEntry } from './types.js';

export interface ExportOptions {
  force: boolean;
}

export interface ExportResult {
  discovered: number;
  scanned: number;
  copied: number;
  skipped: number;
  logPath?: string;
}

function exportedPathFor(config: PplishConfig, file: DiscoveredFile): string {
  const targetName = config.export.layout === 'flatten' ? path.basename(file.relativePath) : file.relativePath;
  return path.posix.join(file.harness, targetName.split(path.sep).join('/'));
}

function resolveExportPath(config: PplishConfig, exportedPath: string): string {
  return path.join(config.exportDir, exportedPath);
}

function skipEntry(file: DiscoveredFile, reason: SkipLogEntry['reason'], details: Partial<SkipLogEntry> = {}): SkipLogEntry {
  return { timestamp: new Date().toISOString(), harness: file.harness, sourcePath: file.sourcePath, reason, ...details };
}

export async function exportSessions(config: PplishConfig, scanner: Scanner, options: ExportOptions): Promise<ExportResult> {
  await mkdir(path.join(config.exportDir, 'logs'), { recursive: true });
  const state = await loadState(config.exportDir);
  const files = await discoverFiles(config.harnesses);
  const seenTargets = new Set<string>();
  const discoveredSources = new Set(files.map((file) => file.sourcePath));
  const logs: SkipLogEntry[] = [];
  let scanned = 0;
  let copied = 0;
  let skipped = 0;

  for (const file of files) {
    const target = exportedPathFor(config, file);
    const targetPath = resolveExportPath(config, target);
    if (seenTargets.has(target)) {
      skipped += 1;
      logs.push(skipEntry(file, 'export_path_collision'));
      continue;
    }
    seenTargets.add(target);

    let hash: string;
    try {
      hash = await sha256File(file.sourcePath);
    } catch (error) {
      skipped += 1;
      logs.push(skipEntry(file, 'unreadable_source', { message: (error as Error).message }));
      continue;
    }

    const previous = state.files[file.sourcePath];
    const needsScan = options.force || !previous || previous.sourceHash !== hash || previous.status !== 'approved';
    if (!needsScan) continue;

    scanned += 1;
    const scan = await scanner.scanFile(file.sourcePath);
    if (scan.status === 'credential_detected') {
      skipped += 1;
      logs.push(skipEntry(file, 'credential_detected'));
      state.files[file.sourcePath] = { harness: file.harness, allowedRoot: file.allowedRoot, sourceHash: hash, exportedPath: target, status: 'skipped', lastScannedAt: new Date().toISOString(), scanner: scan.scanner };
      continue;
    }
    if (scan.status === 'scanner_error' && !config.scanner.failOpen) {
      skipped += 1;
      logs.push(skipEntry(file, 'scanner_error'));
      state.files[file.sourcePath] = { harness: file.harness, allowedRoot: file.allowedRoot, sourceHash: hash, exportedPath: target, status: 'skipped', lastScannedAt: new Date().toISOString(), scanner: scan.scanner };
      continue;
    }
    if (scan.status === 'scanner_error' && config.scanner.failOpen) {
      logs.push(skipEntry(file, 'scanner_error'));
    }

    await mkdir(path.dirname(targetPath), { recursive: true });
    await copyFile(file.sourcePath, targetPath);
    copied += 1;
    state.files[file.sourcePath] = { harness: file.harness, allowedRoot: file.allowedRoot, sourceHash: hash, exportedPath: target, status: 'approved', lastScannedAt: new Date().toISOString(), scanner: scan.scanner };
  }

  if (config.export.pruneStale) {
    for (const [source, entry] of Object.entries(state.files)) {
      if (!discoveredSources.has(source) && entry.status === 'approved') {
        await rm(resolveExportPath(config, entry.exportedPath), { force: true });
        entry.status = 'pruned';
      }
    }
  }

  await saveState(config.exportDir, state);
  const logPath = await appendSkipLog(config.exportDir, logs);
  return { discovered: files.length, scanned, copied, skipped, logPath };
}
```

- [ ] **Step 4: Run exporter tests**

Run: `npm test -- tests/exporter.test.ts`

Expected: PASS.

- [ ] **Step 5: Run full test suite and build**

Run: `npm test && npm run build`

Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add src/exporter.ts tests/exporter.test.ts
git commit -m "feat: add export pipeline"
```

## Task 7: Wire CLI commands

**Files:**
- Modify: `src/index.ts`
- Create: `tests/cli.test.ts`

- [ ] **Step 1: Write failing CLI tests**

Create `tests/cli.test.ts`:

```ts
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { createCli } from '../src/index.js';

describe('CLI commands', () => {
  it('init writes config to the provided path', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'pplish-cli-'));
    const configPath = path.join(dir, 'config.json');
    const cli = createCli();

    await cli.parseAsync(['node', 'pplish', 'init', '--config', configPath]);

    expect(await readFile(configPath, 'utf8')).toContain('"exportDir"');
  });

  it('export validates config and runs export', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'pplish-cli-source-'));
    const exportDir = await mkdtemp(path.join(tmpdir(), 'pplish-cli-export-'));
    const configPath = path.join(exportDir, 'config.json');
    await writeFile(path.join(root, 'session.jsonl'), 'safe\n');
    await writeFile(configPath, JSON.stringify({ exportDir, scanner: { failOpen: true }, harnesses: { pi: { allowedList: [root] } } }));

    const cli = createCli({ scannerFactory: () => ({ scanFile: async () => ({ status: 'scanner_error', scanner: 'trufflehog', message: 'not installed in test' }) }) });
    await cli.parseAsync(['node', 'pplish', 'export', '--config', configPath]);

    expect(await readFile(path.join(exportDir, 'pi', 'session.jsonl'), 'utf8')).toBe('safe\n');
  });
});
```

- [ ] **Step 2: Run tests to verify failure**

Run: `npm test -- tests/cli.test.ts`

Expected: FAIL because `createCli` does not accept injected dependencies or commands yet.

- [ ] **Step 3: Implement CLI commands**

Replace `src/index.ts` with:

```ts
#!/usr/bin/env node
import { Command } from 'commander';
import { defaultConfigPath, loadConfig, writeStarterConfig } from './config.js';
import { exportSessions } from './exporter.js';
import { createTruffleHogScanner, defaultTruffleHogRunner } from './scanner.js';
import type { PplishConfig, Scanner } from './types.js';

export interface CliDeps {
  scannerFactory?: (config: PplishConfig) => Scanner;
}

export function createCli(deps: CliDeps = {}): Command {
  const program = new Command();
  program.name('pplish').description('Export approved agent session files').version('0.1.0');

  program.command('init')
    .description('Create starter config')
    .option('--config <path>', 'config path', defaultConfigPath())
    .option('--force', 'overwrite existing config', false)
    .action(async (options: { config: string; force: boolean }) => {
      await writeStarterConfig(options.config, options.force);
      console.log(`Wrote config to ${options.config}`);
    });

  program.command('export')
    .description('Export approved session files')
    .option('--config <path>', 'config path', defaultConfigPath())
    .option('--force', 'rescan all discovered files', false)
    .action(async (options: { config: string; force: boolean }) => {
      const config = await loadConfig(options.config);
      const scanner = deps.scannerFactory?.(config) ?? createTruffleHogScanner(defaultTruffleHogRunner(config.scanner.timeoutMs));
      const result = await exportSessions(config, scanner, { force: options.force });
      console.log(`Discovered ${result.discovered}, scanned ${result.scanned}, copied ${result.copied}, skipped ${result.skipped}`);
      if (result.logPath) console.log(`Skip log: ${result.logPath}`);
    });

  return program;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  await createCli().parseAsync(process.argv);
}
```

- [ ] **Step 4: Run CLI tests**

Run: `npm test -- tests/cli.test.ts`

Expected: PASS.

- [ ] **Step 5: Run full test suite and build**

Run: `npm test && npm run build`

Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add src/index.ts tests/cli.test.ts
git commit -m "feat: wire init and export commands"
```

## Task 8: README and final verification

**Files:**
- Create: `README.md`

- [ ] **Step 1: Add README**

Create `README.md`:

```md
# pplish

`pplish` exports approved agent-harness session files to a local export directory.

## Commands

```sh
pplish init [--config <path>] [--force]
pplish export [--config <path>] [--force]
```

`pplish init` writes `~/.pplish/config.json` by default, or the path provided with `--config`. It refuses to overwrite an existing config unless `--force` is passed.

`pplish export` validates config, discovers configured session files, scans new or changed files for credentials, and copies approved files to `~/.pplish/exports` by default.

## Config

```json
{
  "exportDir": "~/.pplish/exports",
  "scanner": {
    "type": "trufflehog",
    "failOpen": false,
    "timeoutMs": 30000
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
      "additionalPatterns": []
    },
    "claude": {
      "allowedList": ["~/.claude/projects"],
      "additionalPatterns": []
    }
  }
}
```

## Safety defaults

- Discovery only searches configured allowed directories.
- Scanner failures fail closed by default.
- Files with detected credentials are skipped.
- Skipped files are logged under `<exportDir>/logs`.
- State is stored at `<exportDir>/state.json`.
- Unchanged approved files are not rescanned unless `--force` is passed.
- Session files are treated as regular uncompressed files in v1.
```

- [ ] **Step 2: Run all verification**

Run: `npm test && npm run build`

Expected: PASS.

- [ ] **Step 3: Manually verify CLI help**

Run: `node dist/index.js --help`

Expected output includes `Usage: pplish [options] [command]`, `init`, and `export`.

- [ ] **Step 4: Commit**

```bash
git add README.md
git commit -m "docs: add pplish usage documentation"
```

## Self-review checklist

- Spec coverage: Tasks cover init, export, config validation, built-in/custom harnesses, discovery, hashing, state, scanner adapter, logs, collision handling, fail-open/fail-closed behavior, force rescans, default relative layout, and docs.
- Placeholder scan: No task contains TBD, TODO, or unspecified implementation steps.
- Type consistency: Shared names come from `src/types.ts`; later tasks use the same `PplishConfig`, `Scanner`, `ScanResult`, `StateFile`, and skip reason values.
