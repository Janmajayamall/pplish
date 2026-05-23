#!/usr/bin/env node
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Command } from 'commander';
import { defaultConfigPath, loadConfig, writeStarterConfig } from './config.js';
import { exportSessions, type ProgressReporter } from './exporter.js';
import { createTruffleHogScanner, defaultTruffleHogRunner } from './scanner.js';
import type { PplishConfig, Scanner } from './types.js';

export interface CliDeps {
  scannerFactory?: (config: PplishConfig) => Scanner;
}

interface ConfigOptions {
  config: string;
  force: boolean;
  html?: boolean;
}

function createTTYProgressReporter(): ProgressReporter | undefined {
  if (!process.stdout.isTTY) {
    return undefined;
  }

  const barWidth = 20;
  const render = (completed: number, total: number) => {
    if (total === 0) {
      process.stdout.write('\rExporting [--------------------] 0/0');
      return;
    }

    const filled = Math.floor((completed / total) * barWidth);
    const empty = barWidth - filled;
    process.stdout.write(`\rExporting [${'#'.repeat(filled)}${'-'.repeat(empty)}] ${completed}/${total}`);
  };

  return {
    start(total) {
      render(0, total);
    },
    advance(completed, total) {
      render(completed, total);
    },
    finish() {
      process.stdout.write('\n');
    }
  };
}

export function createCli(deps: CliDeps = {}): Command {
  const program = new Command();
  program.name('pplish').description('Export approved agent session files').version('0.1.0');

  program
    .command('init')
    .description('create starter config')
    .option('--config <path>', 'config file path', defaultConfigPath())
    .option('--force', 'overwrite existing config', false)
    .action(async (options: ConfigOptions) => {
      await writeStarterConfig(options.config, options.force);
      console.log(`Created starter config at ${options.config}`);
    });

  program
    .command('export')
    .description('export approved session files')
    .option('--config <path>', 'config file path', defaultConfigPath())
    .option('--force', 'rescan and recopy approved files', false)
    .option('--html', 'generate HTML session exports for this run')
    .option('--no-html', 'disable HTML session exports for this run')
    .action(async (options: ConfigOptions) => {
      const config = await loadConfig(options.config);
      const scanner = deps.scannerFactory
        ? deps.scannerFactory(config)
        : createTruffleHogScanner(defaultTruffleHogRunner(config.scanner.timeoutMs));
      const result = await exportSessions(config, scanner, {
        force: options.force,
        progress: createTTYProgressReporter(),
        htmlEnabled: options.html
      });
      const logSuffix = result.logPath ? ` skipLog=${result.logPath}` : '';
      const htmlWarningSuffix = result.htmlWarnings?.length ? ` htmlWarnings=${result.htmlWarnings.length}` : '';
      const htmlSuffix = result.htmlIndexPath
        ? ` htmlGenerated=${result.htmlGenerated ?? 0} htmlSkipped=${result.htmlSkipped ?? 0}${htmlWarningSuffix} htmlIndex=${result.htmlIndexPath}`
        : '';
      console.log(
        `discovered=${result.discovered} scanned=${result.scanned} copied=${result.copied} skipped=${result.skipped}${htmlSuffix}${logSuffix}`
      );
    });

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
