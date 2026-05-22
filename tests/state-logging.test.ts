import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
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

  it('returns undefined and writes no file for empty entries', async () => {
    const exportDir = makeTempDir();

    await expect(appendSkipLog(exportDir, [])).resolves.toBeUndefined();

    expect(existsSync(join(exportDir, 'logs'))).toBe(false);
  });
});
