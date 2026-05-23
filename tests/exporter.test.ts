import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { exportSessions } from '../src/exporter.js';
import { loadState } from '../src/state.js';
import type { PplishConfig, ScanResult, Scanner } from '../src/types.js';

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'pplish-exporter-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function config(root: string, exportDir: string, overrides: Partial<PplishConfig> = {}): PplishConfig {
  return {
    exportDir,
    scanner: { type: 'trufflehog', failOpen: false, timeoutMs: 30000, ...overrides.scanner },
    export: {
      layout: overrides.export?.layout ?? 'preserve-relative-paths',
      pruneStale: overrides.export?.pruneStale ?? false,
      keepPreviousOnScanFailure: overrides.export?.keepPreviousOnScanFailure ?? true,
      logVerbosity: overrides.export?.logVerbosity ?? 'minimal',
      html: {
        enabled: overrides.export?.html?.enabled ?? false,
        showRawEvents: overrides.export?.html?.showRawEvents ?? false,
        subagentDirectoryNames: overrides.export?.html?.subagentDirectoryNames ?? { claude: ['subagents'], pi: [] }
      }
    },
    harnesses: overrides.harnesses ?? {
      pi: { allowedList: [root], patterns: ['**/*.jsonl'] }
    }
  };
}

function scanner(results: ScanResult[]): Scanner & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    async scanFile(filePath: string): Promise<ScanResult> {
      calls.push(filePath);
      return results.shift() ?? { status: 'clean', scanner: 'test-scanner' };
    }
  };
}

async function writeSession(root: string, relativePath: string, text: string): Promise<string> {
  const filePath = join(root, relativePath);
  await mkdir(join(filePath, '..'), { recursive: true });
  writeFileSync(filePath, text, 'utf8');
  return filePath;
}

describe('exportSessions', () => {
  it('scans and copies a clean file on the first run', async () => {
    const sourceRoot = makeTempDir();
    const exportDir = makeTempDir();
    await writeSession(sourceRoot, 'nested/session.jsonl', '{"ok":true}\n');
    const testScanner = scanner([{ status: 'clean', scanner: 'test-scanner' }]);

    const result = await exportSessions(config(sourceRoot, exportDir), testScanner, { force: false });

    const exportedPath = join(exportDir, 'pi', 'nested/session.jsonl');
    expect(result).toMatchObject({ discovered: 1, scanned: 1, copied: 1, skipped: 0 });
    expect(existsSync(exportedPath)).toBe(true);
    expect(readFileSync(exportedPath, 'utf8')).toBe('{"ok":true}\n');
    expect(testScanner.calls).toHaveLength(1);
    const state = await loadState(exportDir);
    expect(Object.values(state.files)[0]).toMatchObject({ status: 'approved', exportedPath: 'pi/nested/session.jsonl' });
  });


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

  it('generates html for approved files when enabled', async () => {
    const sourceRoot = makeTempDir();
    const exportDir = makeTempDir();
    await writeSession(sourceRoot, 'session.jsonl', '{"type":"session","id":"s1"}\n{"type":"message","id":"u1","message":{"role":"user","content":"hello"}}\n');

    const result = await exportSessions(
      config(sourceRoot, exportDir, {
        export: { html: { enabled: true, showRawEvents: false, subagentDirectoryNames: { claude: ['subagents'], pi: [] } } } as PplishConfig['export']
      }),
      scanner([{ status: 'clean', scanner: 'test-scanner' }]),
      { force: false }
    );

    expect(result.htmlGenerated).toBe(1);
    expect(result.htmlSkipped).toBe(0);
    expect(result.htmlIndexPath).toBe(join(exportDir, 'html', 'index.html'));
    expect(readFileSync(join(exportDir, 'html', 'index.html'), 'utf8')).toContain('session · unknown time');
  });

  it('rejects when html index generation cannot be completed', async () => {
    const sourceRoot = makeTempDir();
    const exportDir = makeTempDir();
    await writeSession(sourceRoot, 'session.jsonl', '{"type":"session","id":"s1"}\n');
    await mkdir(join(exportDir, 'html', 'index.html'), { recursive: true });

    await expect(exportSessions(
      config(sourceRoot, exportDir, {
        export: { html: { enabled: true, showRawEvents: false, subagentDirectoryNames: { claude: ['subagents'], pi: [] } } } as PplishConfig['export']
      }),
      scanner([{ status: 'clean', scanner: 'test-scanner' }]),
      { force: false }
    )).rejects.toThrow();
  });

  it('generates missing html for unchanged approved files', async () => {
    const sourceRoot = makeTempDir();
    const exportDir = makeTempDir();
    await writeSession(sourceRoot, 'session.jsonl', '{"type":"session","id":"s1"}\n');
    await exportSessions(config(sourceRoot, exportDir), scanner([{ status: 'clean', scanner: 'test-scanner' }]), { force: false });

    const second = await exportSessions(
      config(sourceRoot, exportDir, {
        export: { html: { enabled: true, showRawEvents: false, subagentDirectoryNames: { claude: ['subagents'], pi: [] } } } as PplishConfig['export']
      }),
      scanner([]),
      { force: false }
    );

    expect(second).toMatchObject({ scanned: 0, copied: 0, skipped: 1, htmlGenerated: 1, htmlSkipped: 0 });
    expect(existsSync(join(exportDir, 'html', 'index.html'))).toBe(true);
  });

  it('surfaces html warnings when unchanged approved exports cannot be rendered', async () => {
    const sourceRoot = makeTempDir();
    const exportDir = makeTempDir();
    await writeSession(sourceRoot, 'session.jsonl', '{"type":"session","id":"s1"}\n');
    await exportSessions(config(sourceRoot, exportDir), scanner([{ status: 'clean', scanner: 'test-scanner' }]), { force: false });
    writeFileSync(join(exportDir, 'pi', 'session.jsonl'), '{not json}\n', 'utf8');

    const second = await exportSessions(
      config(sourceRoot, exportDir, {
        export: { html: { enabled: true, showRawEvents: false, subagentDirectoryNames: { claude: ['subagents'], pi: [] } } } as PplishConfig['export']
      }),
      scanner([]),
      { force: false }
    );

    expect(second).toMatchObject({ scanned: 0, copied: 0, skipped: 1, htmlGenerated: 0, htmlSkipped: 1 });
    expect(second.htmlWarnings).toHaveLength(1);
    expect(second.htmlWarnings?.[0]).toContain('Invalid JSONL');
  });

  it('excludes claude subagent paths from html only', async () => {
    const sourceRoot = makeTempDir();
    const exportDir = makeTempDir();
    await writeSession(sourceRoot, 'project/subagents/worker.jsonl', '{"type":"user","message":{"role":"user","content":"hidden"}}\n');

    const result = await exportSessions(
      config(sourceRoot, exportDir, {
        export: { html: { enabled: true, showRawEvents: false, subagentDirectoryNames: { claude: ['subagents'], pi: [] } } } as PplishConfig['export'],
        harnesses: { claude: { allowedList: [sourceRoot], patterns: ['**/*.jsonl'] } }
      }),
      scanner([{ status: 'clean', scanner: 'test-scanner' }]),
      { force: false }
    );

    expect(existsSync(join(exportDir, 'claude', 'project', 'subagents', 'worker.jsonl'))).toBe(true);
    expect(result.htmlGenerated).toBe(0);
    expect(result.htmlSkipped).toBe(1);
    expect(readFileSync(join(exportDir, 'html', 'index.html'), 'utf8')).not.toContain('worker.jsonl');
  });

  it('allows partial export progress reporters', async () => {
    const sourceRoot = makeTempDir();
    const exportDir = makeTempDir();
    await writeSession(sourceRoot, 'session.jsonl', 'clean\n');
    const advances: string[] = [];

    const result = await exportSessions(
      config(sourceRoot, exportDir),
      scanner([{ status: 'clean', scanner: 'test-scanner' }]),
      {
        force: false,
        progress: {
          advance(completed, total) {
            advances.push(`${completed}/${total}`);
          }
        }
      }
    );

    expect(result).toMatchObject({ discovered: 1, scanned: 1, copied: 1, skipped: 0 });
    expect(advances).toEqual(['1/1']);
  });

  it('allows export progress reporters without an advance callback', async () => {
    const sourceRoot = makeTempDir();
    const exportDir = makeTempDir();
    await writeSession(sourceRoot, 'session.jsonl', 'clean\n');
    const events: string[] = [];

    const result = await exportSessions(
      config(sourceRoot, exportDir),
      scanner([{ status: 'clean', scanner: 'test-scanner' }]),
      {
        force: false,
        progress: {
          start(total) {
            events.push(`start:${total}`);
          },
          finish(finalResult) {
            events.push(`finish:${finalResult.discovered}`);
          }
        }
      }
    );

    expect(result).toMatchObject({ discovered: 1, scanned: 1, copied: 1, skipped: 0 });
    expect(events).toEqual(['start:1', 'finish:1']);
  });

  it('skips and logs credential-positive files', async () => {
    const sourceRoot = makeTempDir();
    const exportDir = makeTempDir();
    const sourcePath = await writeSession(sourceRoot, 'secret.jsonl', '{"token":"secret"}\n');
    const testScanner = scanner([
      { status: 'credential_detected', scanner: 'test-scanner', exitCode: 1, message: 'secret detected' }
    ]);

    const result = await exportSessions(config(sourceRoot, exportDir), testScanner, { force: false });

    expect(result).toMatchObject({ discovered: 1, scanned: 1, copied: 0, skipped: 1 });
    expect(result.logPath).toBeDefined();
    expect(existsSync(join(exportDir, 'pi', 'secret.jsonl'))).toBe(false);
    const log = JSON.parse(readFileSync(result.logPath!, 'utf8'));
    expect(log.entries[0]).toMatchObject({ sourcePath, reason: 'credential_detected' });
    expect(log.entries[0]).not.toHaveProperty('scanner');
    expect(log.entries[0]).not.toHaveProperty('exitCode');
    expect(log.entries[0]).not.toHaveProperty('message');
    const state = await loadState(exportDir);
    expect(Object.values(state.files)[0]).toMatchObject({ status: 'skipped' });
  });

  it('does not rescan unchanged approved files unless forced', async () => {
    const sourceRoot = makeTempDir();
    const exportDir = makeTempDir();
    await writeSession(sourceRoot, 'session.jsonl', '{"ok":true}\n');

    await exportSessions(config(sourceRoot, exportDir), scanner([{ status: 'clean', scanner: 'test-scanner' }]), { force: false });
    const secondScanner = scanner([]);
    const second = await exportSessions(config(sourceRoot, exportDir), secondScanner, { force: false });
    const forcedScanner = scanner([{ status: 'clean', scanner: 'test-scanner' }]);
    const forced = await exportSessions(config(sourceRoot, exportDir), forcedScanner, { force: true });

    expect(second).toMatchObject({ discovered: 1, scanned: 0, copied: 0, skipped: 1 });
    expect(secondScanner.calls).toHaveLength(0);
    expect(forced).toMatchObject({ discovered: 1, scanned: 1, copied: 1, skipped: 0 });
    expect(forcedScanner.calls).toHaveLength(1);
  });

  it('copies scanner-error files when fail-open is enabled and logs the failure', async () => {
    const sourceRoot = makeTempDir();
    const exportDir = makeTempDir();
    await writeSession(sourceRoot, 'session.jsonl', '{"ok":true}\n');
    const testScanner = scanner([{ status: 'scanner_error', scanner: 'test-scanner', exitCode: 2, message: 'boom' }]);

    const result = await exportSessions(config(sourceRoot, exportDir, { scanner: { failOpen: true } as PplishConfig['scanner'] }), testScanner, { force: false });

    expect(result).toMatchObject({ discovered: 1, scanned: 1, copied: 1, skipped: 0 });
    expect(result.logPath).toBeDefined();
    expect(existsSync(join(exportDir, 'pi', 'session.jsonl'))).toBe(true);
    const log = JSON.parse(readFileSync(result.logPath!, 'utf8'));
    expect(log.entries[0]).toMatchObject({ reason: 'scanner_error' });
    expect(log.entries[0]).not.toHaveProperty('message');
  });

  it('skips flatten-layout target collisions instead of overwriting', async () => {
    const sourceRoot = makeTempDir();
    const exportDir = makeTempDir();
    await writeSession(sourceRoot, 'a/session.jsonl', 'first\n');
    await writeSession(sourceRoot, 'b/session.jsonl', 'second\n');

    const result = await exportSessions(
      config(sourceRoot, exportDir, { export: { layout: 'flatten' } as PplishConfig['export'] }),
      scanner([{ status: 'clean', scanner: 'test-scanner' }]),
      { force: false }
    );

    const exportedPath = join(exportDir, 'pi', 'session.jsonl');
    expect(result).toMatchObject({ discovered: 2, scanned: 1, copied: 1, skipped: 1 });
    expect(readFileSync(exportedPath, 'utf8')).toBe('first\n');
    expect(result.logPath).toBeDefined();
    const log = JSON.parse(readFileSync(result.logPath!, 'utf8'));
    expect(log.entries[0]).toMatchObject({ reason: 'export_path_collision' });
  });

  it('keeps the old approved export when a changed source later fails closed scanning', async () => {
    const sourceRoot = makeTempDir();
    const exportDir = makeTempDir();
    await writeSession(sourceRoot, 'session.jsonl', 'clean\n');
    await exportSessions(config(sourceRoot, exportDir), scanner([{ status: 'clean', scanner: 'test-scanner' }]), { force: false });
    await writeSession(sourceRoot, 'session.jsonl', 'secret\n');

    const result = await exportSessions(
      config(sourceRoot, exportDir),
      scanner([{ status: 'credential_detected', scanner: 'test-scanner' }]),
      { force: false }
    );

    expect(result).toMatchObject({ discovered: 1, scanned: 1, copied: 0, skipped: 1 });
    expect(readFileSync(join(exportDir, 'pi', 'session.jsonl'), 'utf8')).toBe('clean\n');
  });



  it('rejects harness names that would traverse outside the export directory', async () => {
    const sourceRoot = makeTempDir();
    const exportDir = makeTempDir();
    await writeSession(sourceRoot, 'session.jsonl', 'clean\n');
    const outsidePath = join(dirname(exportDir), 'session.jsonl');
    rmSync(outsidePath, { force: true });

    const result = await exportSessions(
      config(sourceRoot, exportDir, {
        harnesses: { '..': { allowedList: [sourceRoot], patterns: ['**/*.jsonl'] } }
      }),
      scanner([{ status: 'clean', scanner: 'test-scanner' }]),
      { force: false }
    );

    expect(result).toMatchObject({ discovered: 1, scanned: 0, copied: 0, skipped: 1 });
    expect(existsSync(outsidePath)).toBe(false);
    expect(result.logPath).toBeDefined();
    const log = JSON.parse(readFileSync(result.logPath!, 'utf8'));
    expect(log.entries[0]).toMatchObject({ reason: 'invalid_discovered_file_state' });
  });

  it('does not overwrite a pre-existing unmanaged export target', async () => {
    const sourceRoot = makeTempDir();
    const exportDir = makeTempDir();
    await writeSession(sourceRoot, 'session.jsonl', 'new\n');
    const targetPath = join(exportDir, 'pi', 'session.jsonl');
    await mkdir(dirname(targetPath), { recursive: true });
    writeFileSync(targetPath, 'existing\n', 'utf8');
    const testScanner = scanner([{ status: 'clean', scanner: 'test-scanner' }]);

    const result = await exportSessions(config(sourceRoot, exportDir), testScanner, { force: false });

    expect(result).toMatchObject({ discovered: 1, scanned: 0, copied: 0, skipped: 1 });
    expect(readFileSync(targetPath, 'utf8')).toBe('existing\n');
    expect(testScanner.calls).toHaveLength(0);
    expect(result.logPath).toBeDefined();
    const log = JSON.parse(readFileSync(result.logPath!, 'utf8'));
    expect(log.entries[0]).toMatchObject({ reason: 'export_path_collision' });
  });

  it('omits scanner details and raw scanner messages from minimal skip logs', async () => {
    const sourceRoot = makeTempDir();
    const exportDir = makeTempDir();
    await writeSession(sourceRoot, 'secret.jsonl', 'secret\n');
    const testScanner = scanner([
      { status: 'credential_detected', scanner: 'test-scanner', exitCode: 1, message: 'TOKEN=super-secret' }
    ]);

    const result = await exportSessions(config(sourceRoot, exportDir), testScanner, { force: false });

    expect(result.logPath).toBeDefined();
    const log = JSON.parse(readFileSync(result.logPath!, 'utf8'));
    expect(log.entries[0]).toMatchObject({ reason: 'credential_detected' });
    expect(log.entries[0]).not.toHaveProperty('scanner');
    expect(log.entries[0]).not.toHaveProperty('exitCode');
    expect(log.entries[0]).not.toHaveProperty('message');
  });

  it('removes the previous export for the same source on scan failure when configured', async () => {
    const sourceRoot = makeTempDir();
    const exportDir = makeTempDir();
    await writeSession(sourceRoot, 'session.jsonl', 'clean\n');
    await exportSessions(config(sourceRoot, exportDir), scanner([{ status: 'clean', scanner: 'test-scanner' }]), { force: false });
    await writeSession(sourceRoot, 'session.jsonl', 'secret\n');

    const result = await exportSessions(
      config(sourceRoot, exportDir, {
        export: { keepPreviousOnScanFailure: false } as PplishConfig['export']
      }),
      scanner([{ status: 'credential_detected', scanner: 'test-scanner' }]),
      { force: false }
    );

    expect(result).toMatchObject({ discovered: 1, scanned: 1, copied: 0, skipped: 1 });
    expect(existsSync(join(exportDir, 'pi', 'session.jsonl'))).toBe(false);
  });

  it('prunes stale approved exports when configured', async () => {
    const sourceRoot = makeTempDir();
    const exportDir = makeTempDir();
    const sourcePath = await writeSession(sourceRoot, 'session.jsonl', '{"ok":true}\n');
    await exportSessions(config(sourceRoot, exportDir), scanner([{ status: 'clean', scanner: 'test-scanner' }]), { force: false });
    rmSync(sourcePath);

    const result = await exportSessions(
      config(sourceRoot, exportDir, { export: { pruneStale: true } as PplishConfig['export'] }),
      scanner([]),
      { force: false }
    );

    expect(result).toMatchObject({ discovered: 0, scanned: 0, copied: 0, skipped: 0 });
    expect(existsSync(join(exportDir, 'pi', basename(sourcePath)))).toBe(false);
    const state = await loadState(exportDir);
    expect(Object.values(state.files)[0]).toMatchObject({ status: 'pruned' });
  });
});
