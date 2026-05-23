import { promises as fs } from 'node:fs';

export async function readJsonlRecords(filePath: string): Promise<unknown[]> {
  const content = await fs.readFile(filePath, 'utf8');
  const records: unknown[] = [];

  const lines = content.split(/\r?\n/);
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    if (line.trim() === '') {
      continue;
    }

    try {
      records.push(JSON.parse(line));
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new Error(`Invalid JSONL at ${filePath}:${index + 1}: ${message}`);
    }
  }

  return records;
}
