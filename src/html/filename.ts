import { createHash } from 'node:crypto';
import path from 'node:path';

const MAX_READABLE_SLUG_LENGTH = 120;

function sanitizeSegment(value: string): string {
  const sanitized = value
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase();

  return sanitized || 'session';
}

function truncateSlug(value: string): string {
  const truncated = value.slice(0, MAX_READABLE_SLUG_LENGTH).replace(/-+$/g, '');
  return truncated || 'session';
}

export function flatHtmlFileName(harness: string, relativePath: string): string {
  const hash = createHash('sha256').update(`${harness}\0${relativePath}`).digest('hex').slice(0, 8);
  const pathSegments = relativePath.split(/[\\/]+/).filter(Boolean);
  const pathPart = truncateSlug(pathSegments
    .map((segment, index) => sanitizeSegment(index === pathSegments.length - 1 ? segment.replace(/\.[^/.\\]+$/, '') : segment))
    .join('-') || 'session');
  const harnessPart = sanitizeSegment(harness);

  return `${harnessPart}-${pathPart}-${hash}.html`;
}

export function isSubagentRelativePath(relativePath: string, directoryNames: string[]): boolean {
  const configuredNames = new Set(directoryNames);
  return relativePath.split(/[\\/]+/).some((segment) => configuredNames.has(segment));
}

export function htmlOutputPath(exportDir: string, htmlFileName: string): string {
  return path.join(exportDir, 'html', htmlFileName);
}
