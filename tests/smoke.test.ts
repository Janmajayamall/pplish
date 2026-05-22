import { describe, expect, it } from 'vitest';
import { createCli } from '../src/index.js';

describe('CLI module', () => {
  it('creates a pplish command', () => {
    const cli = createCli();
    expect(cli.name()).toBe('pplish');
  });
});
