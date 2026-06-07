import fs from 'fs';
import path from 'path';

const DEFAULTS = {
  deckname: 'KET',
  typename: 'Basic',
  expression: 'Front',
  definition: 'Back',
  sentence: '',
  url: '',
  tags: 'ODH',
  audio: 'Front',
  sentenceAudio: '',
  ttsVoice: 'en-US-AriaNeural',
  preferredaudio: '0',
  dict: 'encn_Collins',
  maxcontext: 1,
  maxexample: 2,
  duplicate: true,
  lookupDelayMs: 500,
  lookupRetries: 2,
  concurrency: 5,
  ankiHost: 'http://127.0.0.1:8765',
};

export function loadConfig(configPath, overrides = {}) {
  const options = { ...DEFAULTS };
  if (!configPath) {
    Object.assign(options, overrides);
  } else {
    const raw = JSON.parse(fs.readFileSync(configPath, 'utf8'));
    Object.assign(options, raw, overrides);
  }
  options.duplicate =
    options.duplicate === true ||
    options.duplicate === '1' ||
    options.duplicate === 1;
  options.maxcontext = Number(options.maxcontext) || 1;
  options.maxexample = Number(options.maxexample) || 2;
  options.lookupDelayMs = Number(options.lookupDelayMs) ?? 500;
  options.lookupRetries = Number(options.lookupRetries) ?? 2;
  options.concurrency = Number(options.concurrency) || 5;
  options.dictSelected = options.dict;
  return options;
}

export function inferWeekTag(wordsPath) {
  const base = path.basename(wordsPath, path.extname(wordsPath));
  const match = base.match(/week[-_]?(\d+)/i);
  return match ? `week-${match[1]}` : null;
}
