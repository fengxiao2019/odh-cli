# Sentence attribution differs by source (Book vs Corpus)

Anki Card 的 Sentence 与 url 字段如何承载「例句来自哪本书、哪一章」，取决于查找来源是 PDF Book 还是 epub Corpus。

## Decision

**Book (PDF)**

- `url = file://path#page=N` — 链接到 PDF 页码
- Sentence 仅含高亮句，不追加来源后缀

**Corpus (epub SQLite)**

- `url = ""` — 留空
- Sentence 末尾追加 `<br><small>{title} · {chapter}</small>`，书名用 OPF 完整标题

## Rationale

- epub 无稳定页码，无法像 PDF 一样用 `#page=N`
- `file://` 指向 epub 章节在 Anki 中不可靠
- 后缀使卡片内自包含来源信息，无需依赖外部链接

## Consequences

- `note-builder.js` 对 Corpus 与 Book 共用同一字段映射；差异在 lookup 层完成
- Corpus 查询 `--query` 与制卡 `findFirst` 均返回带后缀的 Sentence
- PDF 路径（`sentence-finder.js`）行为不变

**Status:** accepted
