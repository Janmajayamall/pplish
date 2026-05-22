import { promises as fs, constants } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import type { PplishConfig } from './types.js';
import { ensureDir, expandHome, isExpandableAbsolute, normalizeAbsolute } from './paths.js';

const nonEmptyString = z.string().min(1);

const harnessSchema = z.object({
  allowedList: z.array(nonEmptyString).min(1),
  patterns: z.array(nonEmptyString).min(1).optional(),
  additionalPatterns: z.array(nonEmptyString).optional()
});

const rawConfigSchema = z.object({
  exportDir: nonEmptyString.default('~/.pplish/exports'),
  scanner: z.object({
    type: z.literal('trufflehog').default('trufflehog'),
    failOpen: z.boolean().default(false),
    timeoutMs: z.number().int().positive().default(30000)
  }).default({}),
  export: z.object({
    layout: z.enum(['preserve-relative-paths', 'flatten']).default('preserve-relative-paths'),
    pruneStale: z.boolean().default(false),
    keepPreviousOnScanFailure: z.boolean().default(true),
    logVerbosity: z.enum(['minimal', 'detailed']).default('minimal')
  }).default({}),
  harnesses: z.record(harnessSchema).refine((value) => Object.keys(value).length > 0, 'at least one harness is required')
});

export function defaultConfigPath(): string {
  return expandHome('~/.pplish/config.json');
}

export function starterConfigJson(): string {
  return `${JSON.stringify({
    exportDir: '~/.pplish/exports',
    scanner: { type: 'trufflehog', failOpen: false, timeoutMs: 30000 },
    export: {
      layout: 'preserve-relative-paths',
      pruneStale: false,
      keepPreviousOnScanFailure: true,
      logVerbosity: 'minimal'
    },
    harnesses: {
      pi: { allowedList: ['~/.pi/agent/sessions'], patterns: ['**/*.jsonl'], additionalPatterns: [] },
      claude: { allowedList: ['~/.claude/projects'], patterns: ['**/*.jsonl'], additionalPatterns: [] },
      customHarness: {
        allowedList: ['/absolute/path/to/sessions'],
        patterns: ['**/*.json', '**/*.jsonl'],
        additionalPatterns: []
      }
    }
  }, null, 2)}\n`;
}

export async function writeStarterConfig(configPath = defaultConfigPath(), force = false): Promise<void> {
  const resolvedPath = normalizeAbsolute(configPath);

  await ensureDir(path.dirname(resolvedPath));

  if (force) {
    await fs.writeFile(resolvedPath, starterConfigJson(), 'utf8');
    return;
  }

  try {
    await fs.writeFile(resolvedPath, starterConfigJson(), { encoding: 'utf8', flag: 'wx' });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
      throw new Error(`Config already exists at ${resolvedPath}; pass --force to overwrite`);
    }
    throw error;
  }
}

export async function loadConfig(configPath = defaultConfigPath()): Promise<PplishConfig> {
  const resolvedPath = normalizeAbsolute(configPath);
  const raw = await fs.readFile(resolvedPath, 'utf8');
  const parsed = rawConfigSchema.parse(JSON.parse(raw));

  for (const harness of Object.values(parsed.harnesses)) {
    for (const allowedDir of harness.allowedList) {
      if (!isExpandableAbsolute(allowedDir)) {
        throw new Error('allowedList entries must be absolute or start with ~');
      }
    }
  }

  if (!isExpandableAbsolute(parsed.exportDir)) {
    throw new Error('exportDir must be absolute or start with ~');
  }

  const exportDir = normalizeAbsolute(parsed.exportDir);
  await ensureDir(exportDir);
  await fs.access(exportDir, constants.W_OK);

  return {
    ...parsed,
    exportDir,
    harnesses: Object.fromEntries(
      Object.entries(parsed.harnesses).map(([name, harness]) => [
        name,
        {
          ...harness,
          allowedList: harness.allowedList.map((allowedDir) => normalizeAbsolute(allowedDir))
        }
      ])
    )
  };
}
