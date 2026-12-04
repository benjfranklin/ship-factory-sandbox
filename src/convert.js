// Unit conversions for length, mass and temperature.
//
// Each unit converts to and from its kind's base unit:
// metres for length, kilograms for mass, degrees Celsius for temperature.

const linear = (kind, factor) => ({
  kind,
  toBase: (value) => value * factor,
  fromBase: (value) => value / factor,
});

const UNITS = {
  // length, base m
  m: linear('length', 1),
  km: linear('length', 1000),
  mi: linear('length', 1609.344),
  ft: linear('length', 0.3048),

  // mass, base kg
  kg: linear('mass', 1),
  lb: linear('mass', 0.45359237),

  // temperature, base C
  C: {
    kind: 'temperature',
    toBase: (value) => value,
    fromBase: (value) => value,
  },
  F: {
    kind: 'temperature',
    toBase: (value) => ((value - 32) * 5) / 9,
    fromBase: (value) => (value * 9) / 5 + 32,
  },
  K: {
    kind: 'temperature',
    toBase: (value) => value - 273.15,
    fromBase: (value) => value + 273.15,
  },
};

function lookup(name) {
  if (!Object.hasOwn(UNITS, name)) {
    throw new RangeError(`Unknown unit: ${name}`);
  }
  return UNITS[name];
}

/**
 * Convert `value` from unit `from` to unit `to`.
 * Throws a RangeError for an unknown unit or a conversion across kinds.
 */
export function convert(value, from, to) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new TypeError(`Value must be a finite number, got: ${value}`);
  }
  const source = lookup(from);
  const target = lookup(to);
  if (source.kind !== target.kind) {
    throw new RangeError(
      `Cannot convert ${from} (${source.kind}) to ${to} (${target.kind})`,
    );
  }
  return target.fromBase(source.toBase(value));
}

/**
 * The supported units, grouped by kind, e.g. { length: ['m', 'km', ...], ... }.
 */
export function units() {
  const byKind = {};
  for (const [name, { kind }] of Object.entries(UNITS)) {
    (byKind[kind] ??= []).push(name);
  }
  return byKind;
}
