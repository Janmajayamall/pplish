import { spawn } from 'node:child_process';
import type { Scanner, ScanResult } from './types.js';

interface RunnerResult {
  code: number | null;
  stdout: string;
  stderr: string;
}

export type TruffleHogRunner = (filePath: string) => Promise<RunnerResult>;

export function defaultTruffleHogRunner(timeoutMs: number): TruffleHogRunner {
  return (filePath: string) =>
    new Promise<RunnerResult>((resolve, reject) => {
      const child = spawn('trufflehog', ['filesystem', '--json', '--no-update', filePath]);
      const stdoutChunks: Buffer[] = [];
      const stderrChunks: Buffer[] = [];
      let settled = false;

      const finish = (callback: () => void) => {
        if (settled) {
          return;
        }
        settled = true;
        clearTimeout(timer);
        callback();
      };

      const timer = setTimeout(() => {
        finish(() => {
          child.kill();
          reject(new Error(`trufflehog timed out after ${timeoutMs}ms`));
        });
      }, timeoutMs);

      child.stdout.on('data', (chunk: Buffer) => stdoutChunks.push(chunk));
      child.stderr.on('data', (chunk: Buffer) => stderrChunks.push(chunk));

      child.on('error', (error) => {
        finish(() => reject(error));
      });

      child.on('close', (code) => {
        finish(() =>
          resolve({
            code,
            stdout: Buffer.concat(stdoutChunks).toString('utf8'),
            stderr: Buffer.concat(stderrChunks).toString('utf8')
          })
        );
      });
    });
}

export function createTruffleHogScanner(runner: TruffleHogRunner): Scanner {
  return {
    async scanFile(filePath: string): Promise<ScanResult> {
      try {
        const result = await runner(filePath);

        if (hasFinding(result.stdout)) {
          return { status: 'credential_detected', scanner: 'trufflehog', exitCode: result.code ?? undefined };
        }

        if (result.code === 0) {
          return { status: 'clean', scanner: 'trufflehog', exitCode: 0 };
        }

        return {
          status: 'scanner_error',
          scanner: 'trufflehog',
          exitCode: result.code ?? undefined,
          message: result.stderr.trim() || `trufflehog exited with code ${result.code}`
        };
      } catch (error) {
        return {
          status: 'scanner_error',
          scanner: 'trufflehog',
          message: error instanceof Error ? error.message : String(error)
        };
      }
    }
  };
}

function hasFinding(stdout: string): boolean {
  return stdout
    .split(/\r?\n/)
    .map((line) => line.trim())
    .some((line) => {
      if (!line) {
        return false;
      }

      try {
        JSON.parse(line);
        return true;
      } catch {
        return false;
      }
    });
}
