#!/usr/bin/env node
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Command } from 'commander';

export function createCli(): Command {
  const program = new Command();
  program.name('pplish').description('Export approved agent session files').version('0.1.0');
  return program;
}

export function isDirectRun(): boolean {
  if (!process.argv[1]) {
    return false;
  }

  try {
    return realpathSync(fileURLToPath(import.meta.url)) === realpathSync(process.argv[1]);
  } catch {
    return false;
  }
}

if (isDirectRun()) {
  await createCli().parseAsync(process.argv);
}
