# Contributing

## Running and testing

This is plain JavaScript (ES modules) on Node 26 or later, with no build step.

```sh
npm ci                          # install the locked dependencies
npm test                        # run every test with node --test
node bin/convert.js 100 C F     # try the CLI
```

## The code

- `src/convert.js` is the library: `convert(value, from, to)` and `units()`.
  Each unit is one entry in its `UNITS` table, with its kind and how it
  converts to and from that kind's base unit (m, kg or C).
- `bin/convert.js` is the CLI on top of it.
- `test/` holds the tests, using `node:test` and `node:assert/strict`.

## Rules

- **Every new unit gets a test.** Add a case to `test/convert.test.js` that
  converts it to and from an existing unit of the same kind, and update the
  `units()` test.
- **No new dependencies.** `picocolors` is the only one. Don't add others,
  runtime or dev.
- Tests run offline and in a read-only sandbox, so they must not use the
  network or open a socket, write outside the working copy or `os.tmpdir()`,
  need a TTY, or depend on the clock or locale.
- Keep `npm test` as the only script in `package.json`.
