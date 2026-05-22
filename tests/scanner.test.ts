import { describe, expect, it } from 'vitest';
import { createTruffleHogScanner, type TruffleHogRunner } from '../src/scanner.js';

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
      message: 'trufflehog timed out'
    });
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
