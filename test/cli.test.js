import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));

function run(...args) {
  return execFileSync(process.execPath, ['bin/convert.js', ...args], {
    cwd: root,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, NO_COLOR: '1' },
  });
}

test('the CLI prints the result to 2 decimals', () => {
  assert.equal(run('100', 'C', 'F'), '100 C = 212.00 F\n');
});

test('the CLI converts to Kelvin', () => {
  assert.equal(run('0', 'C', 'K'), '0 C = 273.15 K\n');
});

test('the CLI exits 1 with a one-line message on bad input', () => {
  assert.throws(() => run('1', 'kg', 'parsec'), (error) => {
    assert.equal(error.status, 1);
    assert.equal(error.stdout, '');
    assert.match(error.stderr, /^error: Unknown unit: parsec\n$/);
    return true;
  });
});
