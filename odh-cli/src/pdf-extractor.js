import fs from 'fs';
import path from 'path';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';

export async function extractBooks(bookPaths) {
  const books = [];
  for (const bookPath of bookPaths) {
    const abs = path.resolve(bookPath);
    if (!fs.existsSync(abs)) {
      throw new Error(`Book not found: ${abs}`);
    }
    const data = new Uint8Array(fs.readFileSync(abs));
    const doc = await getDocument({ data, useSystemFonts: true }).promise;
    const pages = [];

    for (let pageNum = 1; pageNum <= doc.numPages; pageNum++) {
      const page = await doc.getPage(pageNum);
      const content = await page.getTextContent();
      const text = content.items.map((item) => item.str).join(' ').replace(/\s+/g, ' ').trim();
      if (text) pages.push({ page: pageNum, text, source: abs });
    }

    if (!pages.length) {
      throw new Error(`No text layer in PDF (may need OCR): ${abs}`);
    }
    books.push({ source: abs, pages });
  }
  return books;
}
