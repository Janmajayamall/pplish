import { promises as fs } from 'node:fs';
import path from 'node:path';
import { discoverFiles } from './discovery.js';
import { sha256File } from './hash.js';
import { appendSkipLog } from './logging.js';
import { ensureDir } from './paths.js';
import { loadState, saveState } from './state.js';
import type { DiscoveredFile, PplishConfig, Scanner, SkipLogEntry, StateFileEntry } from './types.js';

export interface ExportOptions {
  force: boolean;
}

export interface ExportResult {
  discovered: number;
  scanned: number;
  copied: number;
  skipped: number;
  logPath?: string;
}

export async function exportSessions(
  config: PplishConfig,
  scanner: Scanner,
  options: ExportOptions
): Promise<ExportResult> {
  await ensureDir(path.join(config.exportDir, 'logs'));

  const state = await loadState(config.exportDir);
  const discovered = await discoverFiles(config.harnesses);
  const seenSources = new Set(discovered.map((file) => file.sourcePath));
  const usedTargets = new Set<string>();
  const skipEntries: SkipLogEntry[] = [];
  const now = () => new Date().toISOString();
  const result: ExportResult = { discovered: discovered.length, scanned: 0, copied: 0, skipped: 0 };

  for (const file of discovered) {
    const targetRelativePath = targetRelativePathFor(config, file);
    const targetKey = targetRelativePath.split(path.sep).join('/');

    if (usedTargets.has(targetKey)) {
      result.skipped += 1;
      skipEntries.push(skipEntry(file, 'export_path_collision', now(), { message: `export target already used: ${targetKey}` }));
      state.files[file.sourcePath] = stateEntry(file, '', targetKey, 'skipped', now(), 'exporter');
      continue;
    }
    usedTargets.add(targetKey);

    let sourceHash: string;
    try {
      sourceHash = await sha256File(file.sourcePath);
    } catch (error) {
      result.skipped += 1;
      skipEntries.push(skipEntry(file, 'unreadable_source', now(), { message: errorMessage(error) }));
      state.files[file.sourcePath] = stateEntry(file, '', targetKey, 'skipped', now(), 'exporter');
      continue;
    }

    const previous = state.files[file.sourcePath];
    const unchangedApproved =
      !options.force && previous?.status === 'approved' && previous.sourceHash === sourceHash;

    if (unchangedApproved) {
      result.skipped += 1;
      continue;
    }

    result.scanned += 1;
    const scan = await scanner.scanFile(file.sourcePath);

    if (scan.status === 'credential_detected') {
      result.skipped += 1;
      skipEntries.push(
        skipEntry(file, 'credential_detected', now(), {
          scanner: scan.scanner,
          exitCode: scan.exitCode,
          message: scan.message
        })
      );
      state.files[file.sourcePath] = stateEntry(file, sourceHash, targetKey, 'skipped', now(), scan.scanner);
      continue;
    }

    if (scan.status === 'scanner_error') {
      skipEntries.push(
        skipEntry(file, 'scanner_error', now(), {
          scanner: scan.scanner,
          exitCode: scan.exitCode,
          message: scan.message
        })
      );

      if (!config.scanner.failOpen) {
        result.skipped += 1;
        state.files[file.sourcePath] = stateEntry(file, sourceHash, targetKey, 'skipped', now(), scan.scanner);
        continue;
      }
    }

    await copyFile(file.sourcePath, path.join(config.exportDir, targetRelativePath));
    result.copied += 1;
    state.files[file.sourcePath] = stateEntry(file, sourceHash, targetKey, 'approved', now(), scan.scanner);
  }

  if (config.export.pruneStale) {
    for (const [sourcePath, entry] of Object.entries(state.files)) {
      if (entry.status !== 'approved' || seenSources.has(sourcePath)) {
        continue;
      }

      await fs.rm(path.join(config.exportDir, entry.exportedPath), { force: true });
      state.files[sourcePath] = { ...entry, status: 'pruned', lastScannedAt: now() };
    }
  }

  await saveState(config.exportDir, state);
  const logPath = await appendSkipLog(config.exportDir, skipEntries);

  return logPath ? { ...result, logPath } : result;
}

function targetRelativePathFor(config: PplishConfig, file: DiscoveredFile): string {
  const leaf = config.export.layout === 'flatten' ? path.basename(file.relativePath) : file.relativePath;
  return path.join(file.harness, leaf);
}

async function copyFile(sourcePath: string, targetPath: string): Promise<void> {
  await ensureDir(path.dirname(targetPath));
  await fs.copyFile(sourcePath, targetPath);
}

function stateEntry(
  file: DiscoveredFile,
  sourceHash: string,
  exportedPath: string,
  status: StateFileEntry['status'],
  timestamp: string,
  scanner: string
): StateFileEntry {
  return {
    harness: file.harness,
    allowedRoot: file.allowedRoot,
    sourceHash,
    exportedPath,
    status,
    lastScannedAt: timestamp,
    scanner
  };
}

function skipEntry(
  file: DiscoveredFile,
  reason: SkipLogEntry['reason'],
  timestamp: string,
  details: Partial<Pick<SkipLogEntry, 'scanner' | 'exitCode' | 'message'>> = {}
): SkipLogEntry {
  return {
    timestamp,
    harness: file.harness,
    sourcePath: file.sourcePath,
    reason,
    ...withoutUndefined(details)
  };
}

function withoutUndefined<T extends Record<string, unknown>>(value: T): Partial<T> {
  return Object.fromEntries(Object.entries(value).filter(([, entry]) => entry !== undefined)) as Partial<T>;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
