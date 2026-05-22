import type { HarnessConfig } from './types.js';

const BUILT_IN_PATTERNS: Record<string, string[]> = {
  pi: ['**/*.jsonl'],
  claude: ['**/*.jsonl']
};

const UNKNOWN_HARNESS_PATTERNS = ['**/*.json', '**/*.jsonl'];

export function effectivePatterns(harnessName: string, config: HarnessConfig): string[] {
  const basePatterns = config.patterns ?? BUILT_IN_PATTERNS[harnessName] ?? UNKNOWN_HARNESS_PATTERNS;
  return [...basePatterns, ...(config.additionalPatterns ?? [])];
}
