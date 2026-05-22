import { mkdtempSync, symlinkSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { createCli, isDirectRun } from '../src/index.js';

const originalArgv = [...process.argv];
const tempDirs: string[] = [];

afterEach(() => {
  process.argv.splice(0, process.argv.length, ...originalArgv);
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe('CLI module', () => {
  it('creates a pplish command', () => {
    const cli = createCli();
    expect(cli.name()).toBe('pplish');
  });

  it('detects direct execution through a symlinked bin path', () => {
    const tempDir = mkdtempSync(join(tmpdir(), 'pplish-bin-'));
    tempDirs.push(tempDir);
    const modulePath = resolve('src/index.ts');
    const symlinkPath = join(tempDir, 'pplish');
    symlinkSync(modulePath, symlinkPath);

    expect(isDirectRun(pathToFileURL(modulePath).href, symlinkPath)).toBe(true);
  });
});
