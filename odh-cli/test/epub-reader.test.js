import fs from 'fs';
import os from 'os';
import path from 'path';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EpubReader } from '../src/epub-reader.js';

const fixturePath = path.resolve('test/fixtures/minimal.epub');
const shortName = path.resolve('test/fixtures/WS01_Short.epub');
const longName = path.resolve('test/fixtures/WS01_Longer_Filename_Version.epub');

test('EpubReader.read extracts title and chapter text', () => {
  const reader = new EpubReader();
  const book = reader.read(fixturePath);

  assert.equal(book.title, 'Test Car Book');
  assert.equal(book.chapters.length, 1);
  assert.match(book.chapters[0].text, /red car/i);
});

test('EpubReader.listFiles dedupes same book number by longer filename', () => {
  fs.mkdirSync(path.dirname(shortName), { recursive: true });
  fs.copyFileSync(fixturePath, shortName);
  fs.copyFileSync(fixturePath, longName);

  try {
    const files = EpubReader.listFiles([path.dirname(shortName)]);
    const ws01 = files.filter((f) => f.includes('WS01_'));
    assert.equal(ws01.length, 1);
    assert.equal(path.basename(ws01[0]), path.basename(longName));
  } finally {
    fs.unlinkSync(shortName);
    fs.unlinkSync(longName);
  }
});
