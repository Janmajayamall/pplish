import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { appendSkipLog } from '../src/logging.js';
import { emptyState, loadState, saveState, statePathForExportDir } from '../src/state.js';
import type { SkipLogEntry, StateFile } from '../src/types.js';

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'pplish-state-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe('state file persistence', () => {
  it('loads missing state as empty and saves readable state at the expected path', async () => {
    const exportDir = makeTempDir();
    const expectedPath = join(exportDir, 'state.json');

    await expect(loadState(exportDir)).resolves.toEqual(emptyState());
    expect(statePathForExportDir(exportDir)).toBe(expectedPath);

    const state: StateFile = {
      version: 1,
      files: {
        '/source/session.jsonl': {
          harness: 'pi',
          allowedRoot: '/source',
          sourceHash: 'abc123',
          exportedPath: 'pi/session.jsonl',
          status: 'approved',
          lastScannedAt: '2026-05-22T00:00:00.000Z',
          scanner: 'trufflehog'
        }
      }
    };

    await saveState(exportDir, state);

    expect(existsSync(expectedPath)).toBe(true);
    const text = readFileSync(expectedPath, 'utf8');
    expect(text.endsWith('\n')).toBe(true);
    expect(JSON.parse(text)).toEqual(state);
    await expect(loadState(exportDir)).resolves.toEqual(state);
  });

  it('rejects malformed JSON state files', async () => {
    const exportDir = makeTempDir();
    writeFileSync(statePathForExportDir(exportDir), '{not-json', 'utf8');

    await expect(loadState(exportDir)).rejects.toThrow('Invalid or unsupported state file');
  });

  it('rejects unsupported or structurally invalid state files', async () => {
    const exportDir = makeTempDir();
    const invalidStates = [
      { version: 2, files: {} },
      { version: 1, files: [] },
      { version: 1 },
      null
    ];

    for (const state of invalidStates) {
      writeFileSync(statePathForExportDir(exportDir), `${JSON.stringify(state)}\n`, 'utf8');

      await expect(loadState(exportDir)).rejects.toThrow('Invalid or unsupported state file');
    }
  });

  it('rejects malformed state entries with missing string fields or invalid status', async () => {
    const exportDir = makeTempDir();
    const validEntry = {
      harness: 'pi',
      allowedRoot: '/source',
      sourceHash: 'abc123',
      exportedPath: 'pi/session.jsonl',
      status: 'approved',
      lastScannedAt: '2026-05-22T00:00:00.000Z',
      scanner: 'trufflehog'
    };

    const invalidStates = [
      { version: 1, files: { '/source/session.jsonl': { ...validEntry, harness: 123 } } },
      { version: 1, files: { '/source/session.jsonl': { ...validEntry, exportedPath: undefined } } },
      { version: 1, files: { '/source/session.jsonl': { ...validEntry, status: 'pending' } } },
      { version: 1, files: { '/source/session.jsonl': null } },
      { version: 1, files: { '/source/session.jsonl': [] } }
    ];

    for (const state of invalidStates) {
      writeFileSync(statePathForExportDir(exportDir), `${JSON.stringify(state)}\n`, 'utf8');

      await expect(loadState(exportDir)).rejects.toThrow('Invalid or unsupported state file');
    }
  });
});

describe('skip logging', () => {
  it('writes timestamped log with entries when entries exist', async () => {
    const exportDir = makeTempDir();
    const entries: SkipLogEntry[] = [
      {
        timestamp: '2026-05-22T00:00:00.000Z',
        harness: 'pi',
        sourcePath: '/source/session.jsonl',
        reason: 'credential_detected',
        scanner: 'trufflehog',
        exitCode: 1,
        message: 'secret detected'
      }
    ];

    const logPath = await appendSkipLog(exportDir, entries, '2026-05-22T00-00-00-000Z');

    expect(logPath).toBe(join(exportDir, 'logs', '2026-05-22T00-00-00-000Z.json'));
    const text = readFileSync(logPath!, 'utf8');
    expect(text.endsWith('\n')).toBe(true);
    expect(JSON.parse(text)).toEqual({ entries });
  });

  it('sanitizes caller timestamps so skip logs stay directly under logs', async () => {
    const exportDir = makeTempDir();
    const entries: SkipLogEntry[] = [
      {
        timestamp: '2026-05-22T00:00:00.000Z',
        harness: 'pi',
        sourcePath: '/source/session.jsonl',
        reason: 'scanner_error'
      }
    ];

    const logPath = await appendSkipLog(exportDir, entries, '../nested/../../evil:path');

    expect(logPath).toBe(join(exportDir, 'logs', '..-nested-..-..-evil-path.json'));
    expect(existsSync(logPath!)).toBe(true);
    expect(existsSync(join(exportDir, 'logs', 'nested'))).toBe(false);
    expect(existsSync(join(exportDir, 'evil:path.json'))).toBe(false);
  });

  it('adds deterministic suffixes for duplicate skip log timestamps', async () => {
    const exportDir = makeTempDir();
    const entries: SkipLogEntry[] = [
      {
        timestamp: '2026-05-22T00:00:00.000Z',
        harness: 'pi',
        sourcePath: '/source/session.jsonl',
        reason: 'credential_detected'
      }
    ];

    const firstLogPath = await appendSkipLog(exportDir, entries, '2026-05-22T00-00-00-000Z');
    const secondLogPath = await appendSkipLog(exportDir, entries, '2026-05-22T00-00-00-000Z');

    expect(firstLogPath).toBe(join(exportDir, 'logs', '2026-05-22T00-00-00-000Z.json'));
    expect(secondLogPath).toBe(join(exportDir, 'logs', '2026-05-22T00-00-00-000Z-1.json'));
    expect(readdirSync(join(exportDir, 'logs')).sort()).toEqual([
      '2026-05-22T00-00-00-000Z-1.json',
      '2026-05-22T00-00-00-000Z.json'
    ]);
  });

  it('returns undefined and writes no file for empty entries', async () => {
    const exportDir = makeTempDir();

    await expect(appendSkipLog(exportDir, [])).resolves.toBeUndefined();

    expect(existsSync(join(exportDir, 'logs'))).toBe(false);
  });
});
