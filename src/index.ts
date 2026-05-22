#!/usr/bin/env node
import { Command } from 'commander';

export function createCli(): Command {
  const program = new Command();
  program.name('pplish').description('Export approved agent session files').version('0.1.0');
  return program;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  await createCli().parseAsync(process.argv);
}
