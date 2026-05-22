import { promises as fs } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';

export function expandHome(input: string): string {
  if (input === '~') {
    return homedir();
  }

  if (input.startsWith('~/')) {
    return path.join(homedir(), input.slice(2));
  }

  return input;
}

export function normalizeAbsolute(input: string): string {
  return path.resolve(expandHome(input));
}

export function isExpandableAbsolute(input: string): boolean {
  return input === '~' || input.startsWith('~/') || path.isAbsolute(input);
}

export async function ensureDir(dir: string): Promise<void> {
  await fs.mkdir(dir, { recursive: true });
}
