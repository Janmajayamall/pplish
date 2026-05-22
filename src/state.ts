import { promises as fs } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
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

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error('Invalid or unsupported state file');
  }

  if (!isValidStateFile(parsed)) {
    throw new Error('Invalid or unsupported state file');
  }

  return parsed;
}

export async function saveState(exportDir: string, state: StateFile): Promise<void> {
  await ensureDir(exportDir);

  const statePath = statePathForExportDir(exportDir);
  const tempPath = path.join(exportDir, `.state.${process.pid}.${Date.now()}.${randomUUID()}.tmp`);

  try {
    await fs.writeFile(tempPath, `${JSON.stringify(state, null, 2)}\n`, 'utf8');
    await fs.rename(tempPath, statePath);
  } catch (error) {
    await fs.unlink(tempPath).catch(() => undefined);
    throw error;
  }
}

function isValidStateFile(value: unknown): value is StateFile {
  if (!value || typeof value !== 'object') {
    return false;
  }

  const candidate = value as { version?: unknown; files?: unknown };
  if (candidate.version !== 1 || !isPlainObject(candidate.files)) {
    return false;
  }

  return Object.values(candidate.files).every(isValidStateFileEntry);
}

function isValidStateFileEntry(value: unknown): boolean {
  if (!isPlainObject(value)) {
    return false;
  }

  const entry = value as Record<string, unknown>;
  return (
    typeof entry.harness === 'string' &&
    typeof entry.allowedRoot === 'string' &&
    typeof entry.sourceHash === 'string' &&
    typeof entry.exportedPath === 'string' &&
    isValidFileStatus(entry.status) &&
    typeof entry.lastScannedAt === 'string' &&
    typeof entry.scanner === 'string'
  );
}

function isValidFileStatus(value: unknown): boolean {
  return value === 'approved' || value === 'skipped' || value === 'pruned';
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function isNodeError(error: unknown): error is NodeJS.ErrnoException {
  return error instanceof Error && 'code' in error;
}
