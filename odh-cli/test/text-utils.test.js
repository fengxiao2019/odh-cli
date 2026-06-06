import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatSentenceWithSource } from '../src/text-utils.js';

test('formatSentenceWithSource appends title and chapter', () => {
  const html = 'He drove a <b>car</b> to school.';
  const result = formatSentenceWithSource(html, {
    title: 'Mr. Klutz Is Nuts!',
    chapter: 'chapter01',
  });
  assert.equal(
    result,
    'He drove a <b>car</b> to school.<br><small>Mr. Klutz Is Nuts! · chapter01</small>'
  );
});

test('formatSentenceWithSource returns sentence when no metadata', () => {
  const html = 'Plain sentence.';
  assert.equal(formatSentenceWithSource(html, {}), html);
});
