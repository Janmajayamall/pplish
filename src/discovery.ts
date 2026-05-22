import path from 'node:path';
import fg from 'fast-glob';
import { effectivePatterns } from './harnesses.js';
import type { DiscoveredFile, HarnessConfig } from './types.js';

function isSafePattern(pattern: string): boolean {
  if (path.isAbsolute(pattern)) {
    return false;
  }

  return !pattern.split(/[\\/]+/).includes('..');
}

export async function discoverFiles(harnesses: Record<string, HarnessConfig>): Promise<DiscoveredFile[]> {
  const discovered = new Map<string, DiscoveredFile>();

  for (const [harness, config] of Object.entries(harnesses)) {
    const patterns = effectivePatterns(harness, config).filter(isSafePattern);

    for (const configuredRoot of config.allowedList) {
      const allowedRoot = path.resolve(configuredRoot);
      const relativePaths = await fg(patterns, {
        cwd: allowedRoot,
        onlyFiles: true,
        dot: true,
        unique: true,
        followSymbolicLinks: false
      });

      for (const relativePath of relativePaths) {
        const sourcePath = path.resolve(allowedRoot, relativePath);
        const normalizedRelativePath = relativePath.split(path.sep).join('/');
        const key = `${harness}\0${allowedRoot}\0${normalizedRelativePath}`;
        discovered.set(key, { harness, sourcePath, allowedRoot, relativePath: normalizedRelativePath });
      }
    }
  }

  return [...discovered.values()].sort((a, b) => {
    return (
      a.harness.localeCompare(b.harness) ||
      a.allowedRoot.localeCompare(b.allowedRoot) ||
      a.relativePath.localeCompare(b.relativePath)
    );
  });
}
