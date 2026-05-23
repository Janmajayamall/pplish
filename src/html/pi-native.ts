import { readFile, writeFile } from 'node:fs/promises';
import { PI_REFERENCE_SYSTEM_PROMPT, PI_REFERENCE_TOOLS } from './pi-reference-state.js';

type PiExportModule = {
  exportFromFile(inputPath: string, options: { outputPath: string; themeName: string }): Promise<string>;
};

const piExportModulePath = process.env.PPLISH_PI_EXPORT_MODULE
  ?? '/home/janmjaya/.local/share/fnm/node-versions/v25.2.1/installation/lib/node_modules/@earendil-works/pi-coding-agent/dist/core/export-html/index.js';
const sessionDataPattern = /(<script id="session-data" type="application\/json">)([^<]+)(<\/script>)/;

function injectReferencePiState(html: string): string {
  const match = html.match(sessionDataPattern);
  if (!match) {
    throw new Error('Pi HTML export did not contain session-data script');
  }

  const exportedData = JSON.parse(Buffer.from(match[2], 'base64').toString('utf8')) as {
    header: unknown;
    entries: unknown;
    leafId: unknown;
  };

  const data = {
    header: exportedData.header,
    entries: exportedData.entries,
    leafId: exportedData.leafId,
    systemPrompt: PI_REFERENCE_SYSTEM_PROMPT,
    tools: PI_REFERENCE_TOOLS
  };

  const encoded = Buffer.from(JSON.stringify(data)).toString('base64');
  return html.replace(sessionDataPattern, `$1${encoded}$3`);
}

export async function renderNativePiSessionHtml(inputPath: string, outputPath: string): Promise<void> {
  const { exportFromFile } = await import(piExportModulePath) as PiExportModule;
  await exportFromFile(inputPath, { outputPath, themeName: 'light' });

  const html = await readFile(outputPath, 'utf8');
  await writeFile(outputPath, injectReferencePiState(html), 'utf8');
}
