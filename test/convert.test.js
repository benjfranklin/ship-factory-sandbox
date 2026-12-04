import { test } from 'node:test';
import assert from 'node:assert/strict';
import { convert, units } from '../src/convert.js';

function assertClose(actual, expected, epsilon = 1e-9) {
  assert.ok(
    Math.abs(actual - expected) < epsilon,
    `expected ${actual} to be within ${epsilon} of ${expected}`,
  );
}

test('converts length', () => {
  assertClose(convert(1, 'km', 'm'), 1000);
  assertClose(convert(1, 'mi', 'ft'), 5280);
});

test('converts mass', () => {
  assertClose(convert(1, 'lb', 'kg'), 0.45359237);
  assertClose(convert(10, 'kg', 'lb'), 22.046226218487757);
});

test('converts temperature', () => {
  assertClose(convert(100, 'C', 'F'), 212);
  assertClose(convert(-40, 'F', 'C'), -40);
});

test('converts temperature to and from Kelvin', () => {
  assertClose(convert(0, 'C', 'K'), 273.15);
  assertClose(convert(212, 'F', 'K'), 373.15);
  assertClose(convert(273.15, 'K', 'C'), 0);
  assertClose(convert(373.15, 'K', 'F'), 212);
  assertClose(convert(convert(300, 'K', 'F'), 'F', 'K'), 300);
});

test('converting to the same unit returns the value', () => {
  assert.equal(convert(42, 'ft', 'ft'), 42);
});

test('a round trip returns the original value', () => {
  assertClose(convert(convert(123.45, 'm', 'mi'), 'mi', 'm'), 123.45);
  assertClose(convert(convert(98.6, 'F', 'C'), 'C', 'F'), 98.6);
});

test('an unknown unit throws a RangeError naming the unit', () => {
  assert.throws(() => convert(1, 'parsec', 'm'), {
    name: 'RangeError',
    message: /parsec/,
  });
});

test('a conversion across kinds throws a RangeError naming the units', () => {
  assert.throws(() => convert(1, 'kg', 'm'), {
    name: 'RangeError',
    message: /kg.*m/,
  });
});

test('units() lists the units by kind', () => {
  assert.deepEqual(units(), {
    length: ['m', 'km', 'mi', 'ft'],
    mass: ['kg', 'lb'],
    temperature: ['C', 'F', 'K'],
  });
});
