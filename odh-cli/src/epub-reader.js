import fs from 'fs';
import path from 'path';
import AdmZip from 'adm-zip';
import { DOMParser } from 'linkedom';
import { parseBookNumber } from './filename-parser.js';

function resolveOpfPath(zip) {
  const container = zip.getEntry('META-INF/container.xml');
  if (!container) throw new Error('Invalid epub: missing META-INF/container.xml');
  const doc = new DOMParser().parseFromString(container.getData().toString('utf8'), 'text/xml');
  const rootfile = doc.querySelector('rootfile');
  if (!rootfile) throw new Error('Invalid epub: no rootfile in container.xml');
  return rootfile.getAttribute('full-path');
}

function textFromHtml(html) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const body = doc.body;
  if (!body) return '';

  for (const node of body.querySelectorAll('script, style')) {
    node.remove();
  }

  return body.textContent.replace(/\s+/g, ' ').trim();
}

function firstTitle(metadata) {
  if (!metadata) return '';
  for (const child of metadata.children) {
    const local = (child.localName || child.tagName || '').split(':').pop();
    if (local === 'title') return child.textContent?.trim() || '';
  }
  return '';
}

function parseOpf(opfXml, zip, opfDir) {
  const doc = new DOMParser().parseFromString(opfXml, 'text/xml');
  const title = firstTitle(doc.querySelector('metadata'));

  const manifest = new Map();
  for (const item of doc.querySelectorAll('manifest > item')) {
    manifest.set(item.getAttribute('id'), {
      href: item.getAttribute('href'),
      mediaType: item.getAttribute('media-type'),
    });
  }

  const spine = [];
  for (const itemref of doc.querySelectorAll('spine > itemref')) {
    const id = itemref.getAttribute('idref');
    const entry = manifest.get(id);
    if (!entry) continue;
    if (!entry.mediaType?.includes('html')) continue;
    spine.push({ id, href: entry.href });
  }

  const skipChapter = (id, href) =>
    /title|cover|copyright|dedication|contents|toc|backmatter/i.test(`${id} ${href}`);

  const chapters = [];
  for (const { id, href } of spine) {
    if (skipChapter(id, href)) continue;
    const entryPath = path.posix.join(opfDir, href).replace(/\\/g, '/');
    const entry = zip.getEntry(entryPath);
    if (!entry) continue;
    const text = textFromHtml(entry.getData().toString('utf8'));
    if (!text) continue;
    chapters.push({ id, href, text });
  }

  return { title, chapters };
}

export class EpubReader {
  static listFiles(inputs) {
    const byNumber = new Map();

    for (const input of inputs) {
      const abs = path.resolve(input);
      if (!fs.existsSync(abs)) {
        throw new Error(`Path not found: ${abs}`);
      }

      const files = [];
      const stat = fs.statSync(abs);
      if (stat.isDirectory()) {
        for (const name of fs.readdirSync(abs)) {
          if (name.toLowerCase().endsWith('.epub')) {
            files.push(path.join(abs, name));
          }
        }
      } else if (abs.toLowerCase().endsWith('.epub')) {
        files.push(abs);
      } else {
        throw new Error(`Not an epub file or directory: ${abs}`);
      }

      for (const file of files) {
        const number = parseBookNumber(file) ?? file;
        const existing = byNumber.get(number);
        if (!existing || path.basename(file).length > path.basename(existing).length) {
          byNumber.set(number, file);
        }
      }
    }

    return [...byNumber.values()].sort((a, b) => {
      const na = parseBookNumber(a) ?? 0;
      const nb = parseBookNumber(b) ?? 0;
      return na - nb || a.localeCompare(b);
    });
  }

  read(epubPath) {
    const abs = path.resolve(epubPath);
    const zip = new AdmZip(abs);
    const opfPath = resolveOpfPath(zip);
    const opfDir = path.posix.dirname(opfPath);
    const opfEntry = zip.getEntry(opfPath);
    if (!opfEntry) throw new Error(`Invalid epub: missing ${opfPath}`);

    const { title, chapters } = parseOpf(opfEntry.getData().toString('utf8'), zip, opfDir);
    if (!chapters.length) {
      throw new Error(`No readable chapters in epub: ${abs}`);
    }

    return {
      source: abs,
      title: title || path.basename(abs, '.epub'),
      number: parseBookNumber(abs),
      chapters,
    };
  }
}
