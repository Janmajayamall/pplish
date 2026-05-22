import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { discoverFiles } from '../src/discovery.js';
import { effectivePatterns } from '../src/harnesses.js';
import { sha256File } from '../src/hash.js';

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'pplish-discovery-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe('harness pattern resolution', () => {
  it('uses built-in defaults plus additional patterns', () => {
    expect(effectivePatterns('pi', { allowedList: ['/tmp/sessions'], additionalPatterns: ['**/*.ndjson'] })).toEqual([
      '**/*.jsonl',
      '**/*.ndjson'
    ]);
  });

  it('replaces defaults when patterns is provided', () => {
    expect(
      effectivePatterns('claude', {
        allowedList: ['/tmp/sessions'],
        patterns: ['sessions/**/*.json'],
        additionalPatterns: ['extra/**/*.jsonl']
      })
    ).toEqual(['sessions/**/*.json', 'extra/**/*.jsonl']);
  });
});

describe('discovery and hashing', () => {
  it('finds matching session files under allowed roots and ignores non-matching files', async () => {
    const root = makeTempDir();
    mkdirSync(join(root, 'nested'), { recursive: true });
    mkdirSync(join(root, '.hidden'), { recursive: true });
    writeFileSync(join(root, 'session.jsonl'), '{}\n');
    writeFileSync(join(root, 'nested', 'session.jsonl'), '{}\n');
    writeFileSync(join(root, '.hidden', 'session.jsonl'), '{}\n');
    writeFileSync(join(root, 'notes.txt'), 'ignore me');

    const files = await discoverFiles({ pi: { allowedList: [root] } });

    expect(files).toEqual([
      { harness: 'pi', allowedRoot: root, sourcePath: join(root, '.hidden', 'session.jsonl'), relativePath: '.hidden/session.jsonl' },
      { harness: 'pi', allowedRoot: root, sourcePath: join(root, 'nested', 'session.jsonl'), relativePath: 'nested/session.jsonl' },
      { harness: 'pi', allowedRoot: root, sourcePath: join(root, 'session.jsonl'), relativePath: 'session.jsonl' }
    ]);
  });

  it('returns the known SHA-256 for the string abc', async () => {
    const root = makeTempDir();
    const filePath = join(root, 'abc.txt');
    writeFileSync(filePath, 'abc');

    await expect(sha256File(filePath)).resolves.toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });
});
