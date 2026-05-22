import path from 'node:path';
import { promises as fs } from 'node:fs';
import { ensureDir } from './paths.js';
import type { SkipLogEntry } from './types.js';

export async function appendSkipLog(
  exportDir: string,
  entries: SkipLogEntry[],
  timestamp = new Date().toISOString().replace(/[:.]/g, '-')
): Promise<string | undefined> {
  if (entries.length === 0) {
    return undefined;
  }

  const logsDir = path.join(exportDir, 'logs');
  await ensureDir(logsDir);

  const baseName = sanitizeTimestamp(timestamp);
  const content = `${JSON.stringify({ entries }, null, 2)}\n`;

  for (let attempt = 0; ; attempt += 1) {
    const suffix = attempt === 0 ? '' : `-${attempt}`;
    const logPath = path.join(logsDir, `${baseName}${suffix}.json`);

    try {
      await fs.writeFile(logPath, content, { encoding: 'utf8', flag: 'wx' });
      return logPath;
    } catch (error) {
      if (isNodeError(error) && error.code === 'EEXIST') {
        continue;
      }
      throw error;
    }
  }
}

function sanitizeTimestamp(timestamp: string): string {
  const sanitized = timestamp.replace(/[\\/]+/g, '-').replace(/[^A-Za-z0-9._-]/g, '-');
  return sanitized.length > 0 ? sanitized : 'skip-log';
}

function isNodeError(error: unknown): error is NodeJS.ErrnoException {
  return error instanceof Error && 'code' in error;
}
