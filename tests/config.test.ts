import { mkdtempSync, rmSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { loadConfig, starterConfigJson, writeStarterConfig } from '../src/config.js';
import { expandHome } from '../src/paths.js';

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'pplish-config-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe('paths and config', () => {
  it('expands home paths', () => {
    expect(expandHome('~/.pplish/config.json')).toContain('.pplish/config.json');
  });

  it('loads defaults and validates minimal config', async () => {
    const dir = makeTempDir();
    const configPath = join(dir, 'config.json');
    writeFileSync(configPath, JSON.stringify({ harnesses: { pi: { allowedList: [dir] } } }));

    const config = await loadConfig(configPath);

    expect(config.exportDir).toContain('.pplish/exports');
    expect(config.exportDir).not.toContain('~');
    expect(config.scanner).toEqual({ type: 'trufflehog', failOpen: false, timeoutMs: 30000 });
    expect(config.export).toEqual({
      layout: 'preserve-relative-paths',
      pruneStale: false,
      keepPreviousOnScanFailure: true,
      logVerbosity: 'minimal'
    });
    expect(config.harnesses.pi.allowedList).toEqual([dir]);
  });

  it('rejects relative allowed dirs', async () => {
    const dir = makeTempDir();
    const configPath = join(dir, 'config.json');
    writeFileSync(configPath, JSON.stringify({ harnesses: { pi: { allowedList: ['relative/path'] } } }));

    await expect(loadConfig(configPath)).rejects.toThrow('allowedList entries must be absolute or start with ~');
  });

  it('writes starter config and refuses overwrite unless forced', async () => {
    const dir = makeTempDir();
    const configPath = join(dir, 'nested', 'config.json');

    await writeStarterConfig(configPath, false);
    expect(readFileSync(configPath, 'utf8')).toBe(starterConfigJson());

    await expect(writeStarterConfig(configPath, false)).rejects.toThrow('Config already exists');

    writeFileSync(configPath, '{}');
    await writeStarterConfig(configPath, true);
    expect(readFileSync(configPath, 'utf8')).toBe(starterConfigJson());
  });
});
