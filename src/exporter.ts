import { constants, promises as fs } from 'node:fs';
import path from 'node:path';
import { discoverFiles } from './discovery.js';
import { sha256File } from './hash.js';
import { renderHtmlExports, type HtmlExportFileInput as HtmlExportFile } from './html/export.js';
import { appendSkipLog } from './logging.js';
import { ensureDir } from './paths.js';
import { loadState, saveState } from './state.js';
import type { DiscoveredFile, PplishConfig, ScanResult, Scanner, SkipLogEntry, StateFileEntry } from './types.js';

export interface ProgressReporter {
  start?(total: number): void;
  advance?(completed: number, total: number): void;
  finish?(result: ExportResult): void;
}

export interface ExportOptions {
  force: boolean;
  progress?: ProgressReporter;
  htmlEnabled?: boolean;
}

export interface ExportResult {
  discovered: number;
  scanned: number;
  copied: number;
  skipped: number;
  logPath?: string;
  htmlGenerated?: number;
  htmlSkipped?: number;
  htmlIndexPath?: string;
  htmlWarnings?: string[];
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
  const approvedForHtml = new Map<string, HtmlExportFile>();
  let completed = 0;
  options.progress?.start?.(discovered.length);

  const advanceProgress = () => {
    completed += 1;
    options.progress?.advance?.(completed, discovered.length);
  };

  for (const file of discovered) {
    const targetRelativePath = targetRelativePathFor(config, file);
    const targetKey = targetRelativePath.split(path.sep).join('/');
    let targetPath: string;

    try {
      targetPath = resolveInsideExportDir(config.exportDir, targetKey);
    } catch {
      result.skipped += 1;
      skipEntries.push(skipEntry(file, 'invalid_discovered_file_state', now()));
      state.files[file.sourcePath] = stateEntry(file, '', '', 'skipped', now(), 'exporter');
      advanceProgress();
      continue;
    }

    if (usedTargets.has(targetKey)) {
      result.skipped += 1;
      skipEntries.push(skipEntry(file, 'export_path_collision', now()));
      state.files[file.sourcePath] = stateEntry(file, '', targetKey, 'skipped', now(), 'exporter');
      advanceProgress();
      continue;
    }
    usedTargets.add(targetKey);

    const previous = state.files[file.sourcePath];
    if (await hasUnsafeTargetCollision(targetPath, targetKey, file.sourcePath, state.files)) {
      result.skipped += 1;
      skipEntries.push(skipEntry(file, 'export_path_collision', now()));
      state.files[file.sourcePath] = stateEntry(file, '', targetKey, 'skipped', now(), 'exporter');
      advanceProgress();
      continue;
    }

    let sourceHash: string;
    try {
      sourceHash = await sha256File(file.sourcePath);
    } catch (error) {
      result.skipped += 1;
      skipEntries.push(skipEntry(file, 'unreadable_source', now()));
      state.files[file.sourcePath] = stateEntry(file, '', targetKey, 'skipped', now(), 'exporter');
      advanceProgress();
      continue;
    }

    const unchangedApproved =
      !options.force && previous?.status === 'approved' && previous.sourceHash === sourceHash;

    if (unchangedApproved) {
      if (previous.exportedPath) {
        approvedForHtml.set(file.sourcePath, {
          harness: file.harness,
          relativePath: file.relativePath,
          exportedPath: previous.exportedPath,
          sourcePath: file.sourcePath
        });
      }
      result.skipped += 1;
      advanceProgress();
      continue;
    }

    result.scanned += 1;
    const scan = await scanner.scanFile(file.sourcePath);

    if (scan.status === 'credential_detected') {
      result.skipped += 1;
      skipEntries.push(skipEntry(file, 'credential_detected', now(), logDetailsFor(config, scan)));
      if (!config.export.keepPreviousOnScanFailure) {
        await removePreviousExport(config.exportDir, previous);
      }
      state.files[file.sourcePath] = stateEntry(file, sourceHash, targetKey, 'skipped', now(), scan.scanner);
      advanceProgress();
      continue;
    }

    if (scan.status === 'scanner_error') {
      skipEntries.push(skipEntry(file, 'scanner_error', now(), logDetailsFor(config, scan)));

      if (!config.scanner.failOpen) {
        result.skipped += 1;
        if (!config.export.keepPreviousOnScanFailure) {
          await removePreviousExport(config.exportDir, previous);
        }
        state.files[file.sourcePath] = stateEntry(file, sourceHash, targetKey, 'skipped', now(), scan.scanner);
        advanceProgress();
        continue;
      }
    }

    await copyFile(file.sourcePath, targetPath, previous?.status === 'approved' && previous.exportedPath === targetKey ? false : true);
    result.copied += 1;
    state.files[file.sourcePath] = stateEntry(file, sourceHash, targetKey, 'approved', now(), scan.scanner);
    approvedForHtml.set(file.sourcePath, {
      harness: file.harness,
      relativePath: file.relativePath,
      exportedPath: targetKey,
      sourcePath: file.sourcePath
    });
    advanceProgress();
  }

  if (config.export.pruneStale) {
    for (const [sourcePath, entry] of Object.entries(state.files)) {
      if (entry.status !== 'approved' || seenSources.has(sourcePath)) {
        continue;
      }

      const pruneTarget = safeResolveInsideExportDir(config.exportDir, entry.exportedPath);
      if (!pruneTarget) {
        skipEntries.push({
          timestamp: now(),
          harness: entry.harness,
          sourcePath,
          reason: 'invalid_discovered_file_state'
        });
        continue;
      }

      await fs.rm(pruneTarget, { force: true });
      state.files[sourcePath] = { ...entry, status: 'pruned', lastScannedAt: now() };
    }
  }

  await saveState(config.exportDir, state);
  const logPath = await appendSkipLog(config.exportDir, skipEntries);

  const htmlEnabled = options.htmlEnabled ?? config.export.html.enabled;
  const htmlResult = htmlEnabled
    ? await renderHtmlExports({
        exportDir: config.exportDir,
        showRawEvents: config.export.html.showRawEvents,
        pruneStale: config.export.pruneStale,
        subagentDirectoryNames: config.export.html.subagentDirectoryNames,
        files: [...approvedForHtml.values()]
      })
    : undefined;

  const finalResult: ExportResult = {
    ...result,
    ...(logPath ? { logPath } : {}),
    ...(htmlResult
      ? {
          htmlGenerated: htmlResult.generated.length,
          htmlSkipped: htmlResult.skipped,
          htmlIndexPath: htmlResult.indexPath,
          ...(htmlResult.warnings.length > 0 ? { htmlWarnings: htmlResult.warnings } : {})
        }
      : {})
  };
  options.progress?.finish?.(finalResult);
  return finalResult;
}

function targetRelativePathFor(config: PplishConfig, file: DiscoveredFile): string {
  const leaf = config.export.layout === 'flatten' ? path.basename(file.relativePath) : file.relativePath;
  return path.posix.join(file.harness, leaf.split(path.sep).join('/'));
}

async function copyFile(sourcePath: string, targetPath: string, exclusive: boolean): Promise<void> {
  await ensureDir(path.dirname(targetPath));
  await fs.copyFile(sourcePath, targetPath, exclusive ? constants.COPYFILE_EXCL : 0);
}

function isSafeHarnessName(harness: string): boolean {
  return /^[A-Za-z0-9._-]+$/.test(harness) && harness !== '.' && harness !== '..';
}

function resolveInsideExportDir(exportDir: string, relativePath: string): string {
  if (path.isAbsolute(relativePath)) {
    throw new Error('Export target must be relative');
  }

  const [harness] = relativePath.split('/');
  if (!harness || !isSafeHarnessName(harness)) {
    throw new Error('Unsafe harness name');
  }

  const resolvedExportDir = path.resolve(exportDir);
  const resolvedTarget = path.resolve(resolvedExportDir, relativePath);
  const relativeToExportDir = path.relative(resolvedExportDir, resolvedTarget);

  if (relativeToExportDir === '' || relativeToExportDir.startsWith('..') || path.isAbsolute(relativeToExportDir)) {
    throw new Error('Export target escapes exportDir');
  }

  return resolvedTarget;
}

function safeResolveInsideExportDir(exportDir: string, relativePath: string): string | undefined {
  try {
    return resolveInsideExportDir(exportDir, relativePath);
  } catch {
    return undefined;
  }
}

async function hasUnsafeTargetCollision(
  targetPath: string,
  targetKey: string,
  sourcePath: string,
  stateFiles: Record<string, StateFileEntry>
): Promise<boolean> {
  try {
    await fs.access(targetPath);
  } catch (error) {
    if (isNodeError(error) && error.code === 'ENOENT') {
      return false;
    }
    throw error;
  }

  const owner = Object.entries(stateFiles).find(([, entry]) => entry.exportedPath === targetKey);
  if (!owner || owner[0] !== sourcePath) {
    return true;
  }

  return owner[1].status !== 'approved';
}

async function removePreviousExport(exportDir: string, previous: StateFileEntry | undefined): Promise<void> {
  if (!previous || previous.status !== 'approved') {
    return;
  }

  const previousTarget = safeResolveInsideExportDir(exportDir, previous.exportedPath);
  if (!previousTarget) {
    return;
  }

  await fs.rm(previousTarget, { force: true });
}

function logDetailsFor(
  config: PplishConfig,
  scan: ScanResult
): Partial<Pick<SkipLogEntry, 'scanner' | 'exitCode' | 'message'>> {
  if (config.export.logVerbosity !== 'detailed') {
    return {};
  }

  return withoutUndefined({ scanner: scan.scanner, exitCode: scan.exitCode });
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

function isNodeError(error: unknown): error is NodeJS.ErrnoException {
  return error instanceof Error && 'code' in error;
}
