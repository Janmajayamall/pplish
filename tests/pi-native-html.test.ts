import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { renderHtmlExports } from '../src/html/export.js';

const fixturePath = 'tests/fixtures/pi/2026-05-17T20-45-35-572Z_019e37af-e7d4-755c-88e9-b40037a62c4c.jsonl';
const expectedPath = 'tmp/pi.html';

let tempDir: string | undefined;

afterEach(() => {
  if (tempDir) {
    rmSync(tempDir, { recursive: true, force: true });
    tempDir = undefined;
  }
});

describe('pi native html export', () => {
  it.runIf(process.env.PPLISH_RUN_SANDBOX_TEST === '1')('matches the Pi native HTML export fixture exactly', async () => {
    tempDir = mkdtempSync(join(tmpdir(), 'pplish-pi-html-'));

    const exportedPath = 'pi/session.jsonl';
    mkdirSync(join(tempDir, 'pi'), { recursive: true });
    copyFileSync(fixturePath, join(tempDir, exportedPath));

    const result = await renderHtmlExports({
      exportDir: tempDir,
      showRawEvents: false,
      pruneStale: false,
      subagentDirectoryNames: {},
      files: [{
        harness: 'pi',
        relativePath: '--home-janmjaya-Desktop-poulpy--/2026-05-17T20-45-35-572Z_019e37af-e7d4-755c-88e9-b40037a62c4c.jsonl',
        exportedPath,
        sourcePath: fixturePath
      }]
    });

    expect(result.warnings).toEqual([]);
    expect(result.generated).toHaveLength(1);
    expect(readFileSync(result.generated[0], 'utf8')).toBe(readFileSync(expectedPath, 'utf8'));
  });
});
