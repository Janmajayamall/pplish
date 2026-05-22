import { promises as fs } from 'node:fs';
import path from 'node:path';
import { ensureDir } from './paths.js';
import type { StateFile } from './types.js';

export function emptyState(): StateFile {
  return { version: 1, files: {} };
}

export function statePathForExportDir(exportDir: string): string {
  return path.join(exportDir, 'state.json');
}

export async function loadState(exportDir: string): Promise<StateFile> {
  const statePath = statePathForExportDir(exportDir);

  let text: string;
  try {
    text = await fs.readFile(statePath, 'utf8');
  } catch (error) {
    if (isNodeError(error) && error.code === 'ENOENT') {
      return emptyState();
    }
    throw error;
  }

  const parsed: unknown = JSON.parse(text);
  if (!isValidStateFile(parsed)) {
    throw new Error('Invalid or unsupported state file');
  }

  return parsed;
}

export async function saveState(exportDir: string, state: StateFile): Promise<void> {
  await ensureDir(exportDir);
  await fs.writeFile(statePathForExportDir(exportDir), `${JSON.stringify(state, null, 2)}\n`, 'utf8');
}

function isValidStateFile(value: unknown): value is StateFile {
  if (!value || typeof value !== 'object') {
    return false;
  }

  const candidate = value as { version?: unknown; files?: unknown };
  return candidate.version === 1 && isPlainObject(candidate.files);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function isNodeError(error: unknown): error is NodeJS.ErrnoException {
  return error instanceof Error && 'code' in error;
}
