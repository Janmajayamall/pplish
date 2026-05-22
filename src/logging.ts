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

  const logPath = path.join(logsDir, `${timestamp}.json`);
  await fs.writeFile(logPath, `${JSON.stringify({ entries }, null, 2)}\n`, 'utf8');

  return logPath;
}
