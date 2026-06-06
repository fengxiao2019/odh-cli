import fs from 'fs';
import os from 'os';
import path from 'path';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CorpusStore } from '../src/corpus-store.js';

const fixturePath = path.resolve('test/fixtures/minimal.epub');

function tempDb() {
  return path.join(os.tmpdir(), `corpus-test-${Date.now()}-${Math.random().toString(36).slice(2)}.sqlite`);
}

test('CorpusStore import and lookup', () => {
  const dbPath = tempDb();
  const store = new CorpusStore(dbPath);

  try {
    const stats = store.importFromEpubs([fixturePath]);
    assert.equal(stats.books, 1);
    assert.ok(stats.sentences >= 2);

    const hits = store.findMany('car', 3);
    assert.ok(hits.length >= 1);
    assert.equal(hits[0].url, '');
    assert.match(hits[0].sentence, /<b>car<\/b>/i);
    assert.match(hits[0].sentence, /Test Car Book/);

    const first = store.findFirst('car');
    assert.ok(first);
    assert.equal(first.url, '');
    assert.match(first.sentence, /Test Car Book/);

    const again = store.findFirst('car');
    assert.equal(again.sentence, first.sentence);
    assert.equal(again.matched, first.matched);
  } finally {
    store.close();
    fs.unlinkSync(dbPath);
  }
});

test('CorpusStore findMany respects limit', () => {
  const dbPath = tempDb();
  const store = new CorpusStore(dbPath);

  try {
    store.importFromEpubs([fixturePath]);
    const hits = store.findMany('car', 1);
    assert.equal(hits.length, 1);
  } finally {
    store.close();
    fs.unlinkSync(dbPath);
  }
});
