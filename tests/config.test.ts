import { existsSync, mkdtempSync, rmSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import path, { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { defaultConfigPath, loadConfig, starterConfigJson, writeStarterConfig } from '../src/config.js';
import { ensureDir, expandHome, isExpandableAbsolute, normalizeAbsolute } from '../src/paths.js';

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

  it('normalizes expandable paths to absolute paths', () => {
    expect(normalizeAbsolute('~/.pplish/config.json')).toBe(join(homedir(), '.pplish', 'config.json'));
    expect(normalizeAbsolute('/tmp/../tmp/pplish-config.json')).toBe('/tmp/pplish-config.json');
    expect(path.isAbsolute(normalizeAbsolute('relative/config.json'))).toBe(true);
  });

  it('detects absolute and home-expandable paths', () => {
    expect(isExpandableAbsolute('~')).toBe(true);
    expect(isExpandableAbsolute('~/sessions')).toBe(true);
    expect(isExpandableAbsolute('/var/tmp/sessions')).toBe(true);
    expect(isExpandableAbsolute('relative/sessions')).toBe(false);
    expect(isExpandableAbsolute('../sessions')).toBe(false);
  });

  it('ensures nested directories exist', async () => {
    const dir = makeTempDir();
    const nestedDir = join(dir, 'nested', 'export');

    await ensureDir(nestedDir);

    expect(existsSync(nestedDir)).toBe(true);
  });

  it('returns the default config path under the home directory', () => {
    expect(defaultConfigPath()).toBe(join(homedir(), '.pplish', 'config.json'));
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
      logVerbosity: 'minimal',
      html: {
        enabled: false,
        showRawEvents: false,
        subagentDirectoryNames: {
          claude: ['subagents'],
          pi: []
        }
      }
    });
    expect(config.harnesses.pi.allowedList).toEqual([dir]);
  });

  it('does not share mutable default html subagent directory arrays across loads', async () => {
    const dir = makeTempDir();
    const configPath = join(dir, 'config.json');
    writeFileSync(configPath, JSON.stringify({ harnesses: { pi: { allowedList: [dir] } } }));

    const first = await loadConfig(configPath);
    const second = await loadConfig(configPath);

    first.export.html.subagentDirectoryNames.claude.push('workers');

    expect(second.export.html.subagentDirectoryNames.claude).toEqual(['subagents']);
  });

  it('rejects empty allowed dirs', async () => {
    const dir = makeTempDir();
    const configPath = join(dir, 'config.json');
    writeFileSync(configPath, JSON.stringify({ harnesses: { pi: { allowedList: [''] } } }));

    await expect(loadConfig(configPath)).rejects.toMatchObject({
      issues: [
        expect.objectContaining({
          code: 'too_small',
          path: ['harnesses', 'pi', 'allowedList', 0]
        })
      ]
    });
  });

  it('rejects relative allowed dirs', async () => {
    const dir = makeTempDir();
    const configPath = join(dir, 'config.json');
    writeFileSync(configPath, JSON.stringify({ harnesses: { pi: { allowedList: ['relative/path'] } } }));

    await expect(loadConfig(configPath)).rejects.toThrow('allowedList entries must be absolute or start with ~');
  });

  it('rejects empty harnesses', async () => {
    const dir = makeTempDir();
    const configPath = join(dir, 'config.json');
    writeFileSync(configPath, JSON.stringify({ harnesses: {} }));

    await expect(loadConfig(configPath)).rejects.toMatchObject({
      issues: [
        expect.objectContaining({
          message: 'at least one harness is required',
          path: ['harnesses']
        })
      ]
    });
  });

  it('allows empty allowed lists as harness opt-outs', async () => {
    const dir = makeTempDir();
    const configPath = join(dir, 'config.json');
    writeFileSync(configPath, JSON.stringify({ harnesses: { pi: { allowedList: [] } } }));

    const config = await loadConfig(configPath);

    expect(config.harnesses.pi.allowedList).toEqual([]);
  });

  it('rejects relative export dirs', async () => {
    const dir = makeTempDir();
    const configPath = join(dir, 'config.json');
    writeFileSync(configPath, JSON.stringify({ exportDir: 'relative/exports', harnesses: { pi: { allowedList: [dir] } } }));

    await expect(loadConfig(configPath)).rejects.toThrow('exportDir must be absolute or start with ~');
  });

  it('rejects empty patterns when provided', async () => {
    const dir = makeTempDir();
    const configPath = join(dir, 'config.json');
    writeFileSync(configPath, JSON.stringify({ harnesses: { pi: { allowedList: [dir], patterns: [] } } }));

    await expect(loadConfig(configPath)).rejects.toMatchObject({
      issues: [
        expect.objectContaining({
          code: 'too_small',
          path: ['harnesses', 'pi', 'patterns']
        })
      ]
    });
  });

  it('rejects empty pattern strings', async () => {
    const dir = makeTempDir();
    const configPath = join(dir, 'config.json');
    writeFileSync(configPath, JSON.stringify({ harnesses: { pi: { allowedList: [dir], patterns: [''] } } }));

    await expect(loadConfig(configPath)).rejects.toMatchObject({
      issues: [
        expect.objectContaining({
          code: 'too_small',
          path: ['harnesses', 'pi', 'patterns', 0]
        })
      ]
    });
  });

  it('rejects empty additional pattern strings', async () => {
    const dir = makeTempDir();
    const configPath = join(dir, 'config.json');
    writeFileSync(configPath, JSON.stringify({ harnesses: { pi: { allowedList: [dir], additionalPatterns: [''] } } }));

    await expect(loadConfig(configPath)).rejects.toMatchObject({
      issues: [
        expect.objectContaining({
          code: 'too_small',
          path: ['harnesses', 'pi', 'additionalPatterns', 0]
        })
      ]
    });
  });

  it('loads custom html export config', async () => {
    const dir = makeTempDir();
    const configPath = join(dir, 'config.json');
    writeFileSync(
      configPath,
      JSON.stringify({
        harnesses: { pi: { allowedList: [dir] } },
        export: {
          html: {
            enabled: true,
            showRawEvents: true,
            subagentDirectoryNames: {
              claude: ['subagents', 'workers'],
              customHarness: ['nested-agents']
            }
          }
        }
      })
    );

    const config = await loadConfig(configPath);

    expect(config.export.html).toEqual({
      enabled: true,
      showRawEvents: true,
      subagentDirectoryNames: {
        claude: ['subagents', 'workers'],
        pi: [],
        customHarness: ['nested-agents']
      }
    });
  });

  it('starter config contains required harness structure and trailing newline', () => {
    const configJson = starterConfigJson();
    const parsed = JSON.parse(configJson);

    expect(configJson.endsWith('\n')).toBe(true);
    expect(parsed.export.html).toEqual({
      enabled: false,
      showRawEvents: false,
      subagentDirectoryNames: {
        claude: ['subagents'],
        pi: []
      }
    });
    expect(parsed.harnesses.pi).toEqual({
      allowedList: ['~/.pi/agent/sessions'],
      patterns: ['**/*.jsonl'],
      additionalPatterns: []
    });
    expect(parsed.harnesses.claude).toEqual({
      allowedList: ['~/.claude/projects'],
      patterns: ['**/*.jsonl'],
      additionalPatterns: []
    });
    expect(parsed.harnesses.customHarness).toEqual({
      allowedList: ['/absolute/path/to/sessions'],
      patterns: ['**/*.json', '**/*.jsonl'],
      additionalPatterns: []
    });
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
