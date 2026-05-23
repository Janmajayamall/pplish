import { createHash } from 'node:crypto';
import path from 'node:path';

export const MAX_FLAT_HTML_FILENAME_LENGTH = 200;

const HTML_EXTENSION = '.html';
const HASH_LENGTH = 8;
const HASH_SEPARATOR_LENGTH = 1;
const MAX_READABLE_PREFIX_LENGTH = MAX_FLAT_HTML_FILENAME_LENGTH - HASH_SEPARATOR_LENGTH - HASH_LENGTH - HTML_EXTENSION.length;

function sanitizeSegment(value: string): string {
  const sanitized = value
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase();

  return sanitized || 'session';
}

function truncateReadablePrefix(value: string): string {
  const truncated = value.slice(0, MAX_READABLE_PREFIX_LENGTH).replace(/-+$/g, '');
  return truncated || 'session';
}

export function flatHtmlFileName(harness: string, relativePath: string): string {
  const hash = createHash('sha256').update(`${harness}\0${relativePath}`).digest('hex').slice(0, 8);
  const pathSegments = relativePath.split(/[\\/]+/).filter(Boolean);
  const pathPart = pathSegments
    .map((segment, index) => sanitizeSegment(index === pathSegments.length - 1 ? segment.replace(/\.[^/.\\]+$/, '') : segment))
    .join('-') || 'session';
  const readablePrefix = truncateReadablePrefix(`${sanitizeSegment(harness)}-${pathPart}`);

  return `${readablePrefix}-${hash}${HTML_EXTENSION}`;
}

export function isSubagentRelativePath(relativePath: string, directoryNames: string[]): boolean {
  const configuredNames = new Set(directoryNames);
  return relativePath.split(/[\\/]+/).some((segment) => configuredNames.has(segment));
}

export function htmlOutputPath(exportDir: string, htmlFileName: string): string {
  return path.join(exportDir, 'html', htmlFileName);
}
