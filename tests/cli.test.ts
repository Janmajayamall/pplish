import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { WriteStream } from 'node:tty';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createCli } from '../src/index.js';
import type { PplishConfig, Scanner } from '../src/types.js';

const tempDirs: string[] = [];
const originalStdoutIsTTYDescriptor = Object.getOwnPropertyDescriptor(process.stdout, 'isTTY');

function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'pplish-cli-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  vi.restoreAllMocks();
  if (originalStdoutIsTTYDescriptor) {
    Object.defineProperty(process.stdout, 'isTTY', originalStdoutIsTTYDescriptor);
  } else {
    Reflect.deleteProperty(process.stdout, 'isTTY');
  }
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function setStdoutIsTTY(value: boolean): void {
  Object.defineProperty(process.stdout, 'isTTY', { configurable: true, value });
}

function spyOnStdoutWrite() {
  return vi.spyOn(process.stdout as WriteStream, 'write').mockImplementation(() => true);
}

describe('cli', () => {
  it('init writes starter config to the provided path', async () => {
    const dir = makeTempDir();
    const configPath = join(dir, 'nested', 'config.json');
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);

    await createCli().parseAsync(['node', 'pplish', 'init', '--config', configPath]);

    expect(existsSync(configPath)).toBe(true);
    expect(log).toHaveBeenCalledWith(expect.stringContaining(configPath));
  });

  it('export loads config and uses the injected scanner factory', async () => {
    const sourceRoot = makeTempDir();
    const exportDir = join(makeTempDir(), 'exports');
    const configPath = join(makeTempDir(), 'config.json');
    await mkdir(sourceRoot, { recursive: true });
    writeFileSync(join(sourceRoot, 'session.jsonl'), '{"ok":true}\n', 'utf8');
    writeFileSync(
      configPath,
      JSON.stringify({
        exportDir,
        scanner: { failOpen: true, timeoutMs: 1234 },
        harnesses: { pi: { allowedList: [sourceRoot], patterns: ['**/*.jsonl'] } }
      }),
      'utf8'
    );
    const scanFile = vi.fn<Scanner['scanFile']>().mockResolvedValue({ status: 'clean', scanner: 'test-scanner' });
    const scannerFactory = vi.fn((config: PplishConfig): Scanner => {
      expect(config.exportDir).toBe(exportDir);
      expect(config.scanner.timeoutMs).toBe(1234);
      return { scanFile };
    });
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);

    await createCli({ scannerFactory }).parseAsync(['node', 'pplish', 'export', '--config', configPath, '--force']);

    expect(scannerFactory).toHaveBeenCalledOnce();
    expect(scanFile).toHaveBeenCalledWith(join(sourceRoot, 'session.jsonl'));
    expect(existsSync(join(exportDir, 'pi', 'session.jsonl'))).toBe(true);
    expect(log).toHaveBeenCalledWith(expect.stringContaining('discovered=1 scanned=1 copied=1 skipped=0'));
  });

  it('export accepts --html and --no-html override flags', async () => {
    const sourceRoot = makeTempDir();
    const exportDir = join(makeTempDir(), 'exports');
    const configPath = join(makeTempDir(), 'config.json');
    writeFileSync(join(sourceRoot, 'session.jsonl'), '{"type":"session","id":"s1"}\n', 'utf8');
    writeFileSync(
      configPath,
      JSON.stringify({ exportDir, harnesses: { pi: { allowedList: [sourceRoot], patterns: ['**/*.jsonl'] } } }),
      'utf8'
    );
    const scanFile = vi.fn<Scanner['scanFile']>().mockResolvedValue({ status: 'clean', scanner: 'test-scanner' });
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);

    await createCli({ scannerFactory: () => ({ scanFile }) }).parseAsync(['node', 'pplish', 'export', '--config', configPath, '--html']);
    await createCli({ scannerFactory: () => ({ scanFile }) }).parseAsync(['node', 'pplish', 'export', '--config', configPath, '--no-html']);

    expect(log).toHaveBeenCalledWith(expect.stringContaining('discovered=1'));
  });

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
});
