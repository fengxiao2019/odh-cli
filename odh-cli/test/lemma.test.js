import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toLemma } from '../src/lemma.js';

test('ss suffix is not stripped', () => {
  assert.equal(toLemma('miss'), 'miss');
  assert.equal(toLemma('class'), 'class');
  assert.equal(toLemma('pass'), 'pass');
});

test('short words ending in s are not stripped', () => {
  assert.equal(toLemma('this'), 'this');
  assert.equal(toLemma('plus'), 'plus');
  assert.equal(toLemma('was'), 'was');
});

test('words with length >= 5 ending in s are normalized', () => {
  assert.equal(toLemma('words'), 'word');
  assert.equal(toLemma('birds'), 'bird');
});

test('short words ending in s stay unchanged', () => {
  assert.equal(toLemma('cars'), 'cars');
});

test('ing and ed suffixes are normalized', () => {
  assert.equal(toLemma('running'), 'run');
  assert.equal(toLemma('harder'), 'hard');
});
