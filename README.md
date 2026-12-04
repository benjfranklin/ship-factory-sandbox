# units-converter

A small units converter: a JavaScript library and a command-line tool.
It converts between units of the same kind:

| Kind | Units |
|---|---|
| length | `m`, `km`, `mi`, `ft` |
| mass | `kg`, `lb` |
| temperature | `C`, `F`, `K` |

This is Ship Factory's sandbox repo, which the factory uses for its live runs.

## Setup

You need Node 26 or later.

```sh
npm ci
npm test
```

## The CLI

```sh
node bin/convert.js 100 C F     # 100 C = 212.00 F
node bin/convert.js 5 km mi     # 5 km = 3.11 mi
node bin/convert.js --list      # the units, by kind
```

It prints the result to 2 decimals. An unknown unit, a conversion across kinds
or a value that isn't a number prints a one-line error and exits 1.
Set `NO_COLOR=1` to turn colour off.

## The library

```js
import { convert, units } from './src/convert.js';

convert(1, 'mi', 'km'); // 1.609344
units(); // { length: ['m', 'km', 'mi', 'ft'], mass: ['kg', 'lb'], temperature: ['C', 'F', 'K'] }
```

`convert` throws a `RangeError` for an unknown unit or a conversion across kinds.
