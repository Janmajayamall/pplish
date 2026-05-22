import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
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

  it('discovers no files for harnesses with empty allowed lists', async () => {
    const root = makeTempDir();
    writeFileSync(join(root, 'session.jsonl'), '{}\n');

    const files = await discoverFiles({ pi: { allowedList: [] } });

    expect(files).toEqual([]);
  });

  it('sorts discovered files by stable codepoint order', async () => {
    const root = makeTempDir();
    writeFileSync(join(root, 'a.jsonl'), '{}\n');
    writeFileSync(join(root, 'B.jsonl'), '{}\n');

    const files = await discoverFiles({ pi: { allowedList: [root] } });

    expect(files.map((file) => file.relativePath)).toEqual(['B.jsonl', 'a.jsonl']);
  });

  it('does not let parent-directory traversal patterns discover files outside an allowed root', async () => {
    const parent = makeTempDir();
    const root = join(parent, 'allowed');
    const outside = join(parent, 'outside');
    mkdirSync(root, { recursive: true });
    mkdirSync(outside, { recursive: true });
    writeFileSync(join(outside, 'session.jsonl'), '{}\n');

    const files = await discoverFiles({ pi: { allowedList: [root], patterns: ['../outside/*.jsonl'] } });

    expect(files).toEqual([]);
  });

  it('does not let absolute patterns discover files outside an allowed root', async () => {
    const root = makeTempDir();
    const outside = makeTempDir();
    writeFileSync(join(outside, 'session.jsonl'), '{}\n');

    const files = await discoverFiles({ pi: { allowedList: [root], patterns: [resolve(outside, '*.jsonl')] } });

    expect(files).toEqual([]);
  });

  it('returns the known SHA-256 for the string abc', async () => {
    const root = makeTempDir();
    const filePath = join(root, 'abc.txt');
    writeFileSync(filePath, 'abc');

    await expect(sha256File(filePath)).resolves.toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });
});
