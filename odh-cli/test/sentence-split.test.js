import { test } from 'node:test';
import assert from 'node:assert/strict';
import { splitSentences } from '../src/sentence-split.js';

test('filters chapter headings like "1 Something Short"', () => {
  const text = '1 Mr. Klutz Is Nuts! He drove a red car to school today.';
  const sentences = splitSentences(text);
  assert.equal(sentences.length, 1);
  assert.match(sentences[0], /red car/);
});

test('filters short sentences under five words', () => {
  const text = 'Hello there friend. The children played in the park all afternoon.';
  const sentences = splitSentences(text);
  assert.equal(sentences.length, 1);
  assert.match(sentences[0], /played in the park/);
});

test('keeps body sentences with ending punctuation', () => {
  const text =
    'The teacher asked everyone to bring their books tomorrow morning. ' +
    'Nobody wanted to miss the field trip next week.';
  const sentences = splitSentences(text);
  assert.equal(sentences.length, 2);
});
