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

function compareCodepoints(left: string, right: string): number {
  const leftCodepoints = Array.from(left);
  const rightCodepoints = Array.from(right);
  const length = Math.min(leftCodepoints.length, rightCodepoints.length);

  for (let index = 0; index < length; index += 1) {
    const leftCodepoint = leftCodepoints[index].codePointAt(0)!;
    const rightCodepoint = rightCodepoints[index].codePointAt(0)!;

    if (leftCodepoint !== rightCodepoint) {
      return leftCodepoint - rightCodepoint;
    }
  }

  return leftCodepoints.length - rightCodepoints.length;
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
      compareCodepoints(a.harness, b.harness) ||
      compareCodepoints(a.allowedRoot, b.allowedRoot) ||
      compareCodepoints(a.relativePath, b.relativePath)
    );
  });
}
