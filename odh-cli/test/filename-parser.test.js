import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseBookNumber } from '../src/filename-parser.js';

test('parses WS number from filename', () => {
  assert.equal(parseBookNumber('WS06_Mr. Hynde Is Out of His Mind!.epub'), 6);
  assert.equal(parseBookNumber('/books/WS14_Miss Holly Is Too Jolly!.epub'), 14);
});

test('returns null when pattern missing', () => {
  assert.equal(parseBookNumber('random-book.epub'), null);
  assert.equal(parseBookNumber('ws6_no_leading_zero.epub'), null);
});
