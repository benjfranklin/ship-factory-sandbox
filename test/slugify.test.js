import { test } from 'node:test';
import assert from 'node:assert/strict';
import { slugify } from '../src/slugify.js';

test('lower-cases and hyphenates', () => {
  assert.equal(slugify('Hello, World!'), 'hello-world');
  assert.equal(slugify('  Ship   Factory  '), 'ship-factory');
  assert.equal(slugify(''), '');
});

test('removes accents', () => {
  assert.equal(slugify('Café Crème'), 'cafe-creme');
});

test('collapses runs and trims hyphens', () => {
  assert.equal(slugify('a -- ,. b'), 'a-b');
  assert.equal(slugify('---a---'), 'a');
  assert.equal(slugify('!!!'), '');
});
