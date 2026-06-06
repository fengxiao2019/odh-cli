import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { parseHTML } from 'linkedom';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ODH_DICT_DIR = path.resolve(__dirname, '../../ODH/src/dict');

let dictInstance = null;
let dictName = null;

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function setupGlobals() {
  global.DOMParser = class {
    parseFromString(html, type) {
      const { document } = parseHTML(html);
      return document;
    }
  };

  global.api = {
    async fetch(url) {
      const res = await fetch(url, {
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; odh-cli/0.1)' },
      });
      if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
      return res.text();
    },
    async locale() {
      return 'zh-CN';
    },
    async deinflect() {
      return null;
    },
  };
}

export async function loadDictionary(name, options) {
  setupGlobals();
  const scriptPath = path.join(ODH_DICT_DIR, `${name}.js`);
  if (!fs.existsSync(scriptPath)) {
    throw new Error(`Dictionary script not found: ${scriptPath}`);
  }

  const scriptText = fs.readFileSync(scriptPath, 'utf8');
  const DictClass = eval(`(${scriptText})`);
  if (!DictClass || typeof DictClass !== 'function') {
    throw new Error(`Invalid dictionary script: ${name}`);
  }

  dictInstance = new DictClass(options);
  if (typeof dictInstance.setOptions === 'function') {
    dictInstance.setOptions(options);
  }
  dictName = name;
}

export async function lookupWord(word, retries = 2) {
  if (!dictInstance) throw new Error('Dictionary not loaded');

  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const notes = await dictInstance.findTerm(word);
      if (notes?.length) return notes;
    } catch {
      // retry
    }
    if (attempt < retries) await sleep(1000);
  }
  return null;
}

export function getDictName() {
  return dictName;
}
