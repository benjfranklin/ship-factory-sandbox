#!/usr/bin/env node
// Usage: node bin/convert.js <value> <from> <to>
//        node bin/convert.js --list

import pc from 'picocolors';
import { convert, units } from '../src/convert.js';

const USAGE = 'usage: convert <value> <from> <to> | convert --list';

function fail(message) {
  process.stderr.write(`${pc.red('error:')} ${message}\n`);
  process.exitCode = 1;
}

function main(args) {
  if (args.length === 1 && args[0] === '--list') {
    for (const [kind, names] of Object.entries(units())) {
      process.stdout.write(`${pc.bold(kind)}: ${names.join(', ')}\n`);
    }
    return;
  }

  if (args.length !== 3) {
    fail(USAGE);
    return;
  }

  const [rawValue, from, to] = args;
  const value = Number(rawValue);
  if (rawValue.trim() === '' || !Number.isFinite(value)) {
    fail(`not a number: ${rawValue}`);
    return;
  }

  let result;
  try {
    result = convert(value, from, to);
  } catch (error) {
    fail(error.message);
    return;
  }
  process.stdout.write(`${rawValue} ${from} = ${pc.green(result.toFixed(2))} ${to}\n`);
}

main(process.argv.slice(2));
