import { promises as fs } from 'node:fs';
import path from 'node:path';
import { flatHtmlFileName, htmlOutputPath, isSubagentRelativePath } from './filename.js';
import { readJsonlRecords } from './jsonl.js';
import { normalizeSessionRecords } from './normalize.js';
import { renderNativePiSessionHtml } from './pi-native.js';
import { renderIndexHtml, renderSessionHtml } from './render.js';
import type { NormalizedSession } from './types.js';

export interface HtmlExportFileInput {
  harness: string;
  relativePath: string;
  exportedPath: string;
  sourcePath: string;
}

export interface RenderHtmlExportsInput {
  exportDir: string;
  showRawEvents: boolean;
  pruneStale: boolean;
  subagentDirectoryNames: Record<string, string[]>;
  files: HtmlExportFileInput[];
}

export interface RenderHtmlExportsResult {
  generated: string[];
  skipped: number;
  indexPath: string;
  warnings: string[];
}

function warningFor(file: HtmlExportFileInput, error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return `Failed to render ${file.harness}:${file.relativePath}: ${message}`;
}

function resolveExportedPath(exportDir: string, exportedPath: string): string {
  const pathSegments = exportedPath.split(/[\\/]+/);
  if (path.isAbsolute(exportedPath) || path.win32.isAbsolute(exportedPath) || pathSegments.includes('..')) {
    throw new Error(`Unsafe exported path "${exportedPath}": must be relative and stay within export directory`);
  }

  const resolvedPath = path.resolve(exportDir, exportedPath);
  const relativePath = path.relative(exportDir, resolvedPath);
  if (relativePath.startsWith('..') || path.isAbsolute(relativePath)) {
    throw new Error(`Unsafe exported path "${exportedPath}": must be relative and stay within export directory`);
  }

  return resolvedPath;
}

async function pruneStaleHtmlFiles(htmlDir: string, keepFileNames: Set<string>): Promise<void> {
  const entries = await fs.readdir(htmlDir, { withFileTypes: true });

  await Promise.all(entries.map(async (entry) => {
    if (!entry.isFile() || !entry.name.endsWith('.html') || keepFileNames.has(entry.name)) {
      return;
    }

    await fs.unlink(path.join(htmlDir, entry.name));
  }));
}

export async function renderHtmlExports(input: RenderHtmlExportsInput): Promise<RenderHtmlExportsResult> {
  const htmlDir = path.join(input.exportDir, 'html');
  await fs.mkdir(htmlDir, { recursive: true });

  const generated: string[] = [];
  const renderedSessions: NormalizedSession[] = [];
  const warnings: string[] = [];
  let skipped = 0;

  for (const file of input.files) {
    const subagentNames = input.subagentDirectoryNames[file.harness] ?? [];
    if (isSubagentRelativePath(file.relativePath, subagentNames)) {
      skipped += 1;
      continue;
    }

    try {
      const htmlFileName = flatHtmlFileName(file.harness, file.relativePath);
      const records = await readJsonlRecords(resolveExportedPath(input.exportDir, file.exportedPath));
      const session = normalizeSessionRecords({
        harness: file.harness,
        relativePath: file.relativePath,
        sourcePath: file.sourcePath,
        exportedPath: file.exportedPath,
        htmlFileName,
        records,
        showRawEvents: input.showRawEvents
      });
      const outputPath = htmlOutputPath(input.exportDir, htmlFileName);

      const isNativePiSession = file.harness === 'pi'
        && records.some((record) => typeof record === 'object' && record !== null && !Array.isArray(record)
          && (record as Record<string, unknown>).type === 'session'
          && (record as Record<string, unknown>).version === 3);

      if (isNativePiSession) {
        await renderNativePiSessionHtml(resolveExportedPath(input.exportDir, file.exportedPath), outputPath);
      } else {
        await fs.writeFile(outputPath, renderSessionHtml(session), 'utf8');
      }
      generated.push(outputPath);
      renderedSessions.push(session);
    } catch (error) {
      skipped += 1;
      warnings.push(warningFor(file, error));
    }
  }

  const indexPath = path.join(htmlDir, 'index.html');
  await fs.writeFile(indexPath, renderIndexHtml(renderedSessions), 'utf8');

  if (input.pruneStale) {
    const keepFileNames = new Set(['index.html', ...generated.map((filePath) => path.basename(filePath))]);
    await pruneStaleHtmlFiles(htmlDir, keepFileNames);
  }

  return { generated, skipped, indexPath, warnings };
}
