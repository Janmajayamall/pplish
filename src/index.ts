#!/usr/bin/env node
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Command } from 'commander';

export function createCli(): Command {
  const program = new Command();
  program.name('pplish').description('Export approved agent session files').version('0.1.0');
  return program;
}

export function isDirectRun(moduleUrl = import.meta.url, invokedPath = process.argv[1]): boolean {
  if (!invokedPath) {
    return false;
  }

  try {
    return realpathSync(fileURLToPath(moduleUrl)) === realpathSync(invokedPath);
  } catch {
    return false;
  }
}

if (isDirectRun()) {
  await createCli().parseAsync(process.argv);
}
