import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createTruffleHogScanner, defaultTruffleHogRunner, type TruffleHogRunner } from '../src/scanner.js';

describe('trufflehog scanner', () => {
  it('returns clean when trufflehog exits 0 with empty stdout', async () => {
    const scanner = createTruffleHogScanner(async () => ({ code: 0, stdout: '', stderr: '' }));

    await expect(scanner.scanFile('/tmp/session.json')).resolves.toEqual({
      status: 'clean',
      scanner: 'trufflehog',
      exitCode: 0
    });
  });

  it('returns credential_detected when JSON output contains a finding', async () => {
    const finding = '{"SourceMetadata":{"Data":{"Filesystem":{"file":"/tmp/session.json"}}},"Raw":"secret"}';
    const scanner = createTruffleHogScanner(async () => ({ code: 183, stdout: `${finding}\n`, stderr: '' }));

    await expect(scanner.scanFile('/tmp/session.json')).resolves.toEqual({
      status: 'credential_detected',
      scanner: 'trufflehog',
      exitCode: 183
    });
  });

  it('returns scanner_error when the runner throws', async () => {
    const scanner = createTruffleHogScanner(async () => {
      throw new Error('trufflehog timed out');
    });

    await expect(scanner.scanFile('/tmp/session.json')).resolves.toEqual({
      status: 'scanner_error',
      scanner: 'trufflehog',
      message: 'trufflehog scanner failed'
    });
  });


  it('returns a sanitized scanner_error when trufflehog exits non-zero', async () => {
    const scanner = createTruffleHogScanner(async () => ({
      code: 2,
      stdout: '',
      stderr: 'sensitive diagnostic: token=secret-token'
    }));

    await expect(scanner.scanFile('/tmp/session.json')).resolves.toEqual({
      status: 'scanner_error',
      scanner: 'trufflehog',
      exitCode: 2,
      message: 'trufflehog scanner failed with exit code 2'
    });
  });

  it('returns a sanitized scanner_error when the runner throws', async () => {
    const scanner = createTruffleHogScanner(async () => {
      throw new Error('sensitive timeout detail token=secret-token');
    });

    await expect(scanner.scanFile('/tmp/session.json')).resolves.toEqual({
      status: 'scanner_error',
      scanner: 'trufflehog',
      message: 'trufflehog scanner failed'
    });
  });

  it('rejects only after SIGKILL fallback closes a timed-out process', async () => {
    const binDir = await mkdtemp(join(tmpdir(), 'pplish-trufflehog-'));
    const logPath = join(binDir, 'signals.log');
    const trufflehogPath = join(binDir, 'trufflehog');
    await writeFile(
      trufflehogPath,
      `#!/usr/bin/env node
const fs = require('node:fs');
process.on('SIGTERM', () => fs.appendFileSync('${logPath}', 'TERM\\n'));
setInterval(() => {}, 1000);
`,
      { mode: 0o755 }
    );
    const originalPath = process.env.PATH;
    process.env.PATH = `${binDir}:${originalPath ?? ''}`;

    try {
      await expect(defaultTruffleHogRunner(50)('/tmp/session.json')).rejects.toThrow('trufflehog scanner timed out after 50ms');
      await expect(readSignalLog(logPath)).resolves.toContain('TERM');
    } finally {
      process.env.PATH = originalPath;
    }
  });

  it('passes the file path to the runner', async () => {
    let receivedPath: string | undefined;
    const runner: TruffleHogRunner = async (filePath) => {
      receivedPath = filePath;
      return { code: 0, stdout: '', stderr: '' };
    };
    const scanner = createTruffleHogScanner(runner);

    await scanner.scanFile('/tmp/session.json');

    expect(receivedPath).toBe('/tmp/session.json');
  });
});

async function readSignalLog(path: string): Promise<string> {
  const { readFile } = await import('node:fs/promises');
  return readFile(path, 'utf8');
}
