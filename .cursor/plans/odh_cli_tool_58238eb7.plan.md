---
name: ODH CLI Tool
overview: 在 KETPrepare 下新建 Node.js CLI（`odh-cli`），复用 ODH 词典脚本与 Anki 卡片格式，从 PDF 书籍中提取单词例句，查词释义后通过 AnkiConnect 批量制卡。
todos:
  - id: scaffold
    content: 创建 odh-cli/ 项目：package.json、config.example.json、CLI 骨架
    status: pending
  - id: pdf-extract
    content: 实现 pdf-extractor.js：pdfjs-dist 逐页文本 + 页码索引
    status: pending
  - id: sentence
    content: 移植 text.js cutSentence 到 sentence-finder.js，实现首次命中例句提取
    status: pending
  - id: dict-runner
    content: 实现 dict-runner.js：mock api + 加载 ODH encn_Collins.js
    status: pending
  - id: anki-pipeline
    content: 实现 note-builder / format-note / ankiconnect，打通制卡流程
    status: pending
  - id: word-input
    content: 支持 txt/csv/md 单词列表解析（兼容 data/week-*.csv）
    status: pending
  - id: dry-run-test
    content: 用 week-13 词汇 + 测试 PDF 验证 dry-run 与 AnkiConnect 推送
    status: pending
isProject: false
---

# ODH 书籍取词制卡 CLI

## 目标

构建命令行工具，输入**Word List** + **Book（可多个 PDF）**，为每个单词生成一张 **Card**（书中未命中也创建）：
- **expression** — Word List 原词（**Expression**）
- **definition** — ODH 词典脚本返回的 HTML 释义（含 inline CSS）
- **sentence** — 单词在 Book 中首次出现所在句子（`<b>` 高亮）；未找到则**留空**
- **url** — 命中时填来源 Book 路径 + 页码；未命中则留空

卡片 **Field Mapping** 与 ODH 完全一致（默认仅 Front/Back）；用户可在 config 中启用 sentence/url 等字段，行为同 ODH 选项页。

## 架构

```mermaid
flowchart LR
  subgraph input [Input]
    Words[words.txt/csv]
    PDFs[book.pdf list]
    Config[odh.config.json]
  end

  subgraph core [odh-cli Node]
    CLI[cli.js]
    PDF[pdf-extractor.js]
    Sentence[sentence-finder.js]
    Dict[dict-runner.js]
    Note[note-builder.js]
    Anki[ankiconnect.js]
  end

  subgraph reuse [Reuse from ODH]
    DictScripts[ODH/src/dict/*.js]
    TextLogic[text.js cutSentence]
    FormatNote[backend.js formatNote]
  end

  Words --> CLI
  PDFs --> CLI
  Config --> CLI
  CLI --> PDF
  PDF --> Sentence
  Sentence --> Note
  CLI --> Dict
  Dict --> DictScripts
  Sentence --> TextLogic
  Dict --> Note
  Note --> FormatNote
  FormatNote --> Anki
```

## 项目结构

在 [KETPrepare/odh-cli/](KETPrepare/odh-cli/) 新建：

| 文件 | 职责 |
|------|------|
| `package.json` | 依赖：`pdfjs-dist`, `linkedom`, `commander` |
| `src/cli.js` | 参数解析、主流程编排 |
| `src/pdf-extractor.js` | 用 pdfjs-dist 逐页提取纯文本，保留 `{page, text, source}` |
| `src/sentence-finder.js` | 移植 `cutSentence`；按 **Lemma** 做词形匹配（剥离 -ing/-ed/-s/-es 等常见后缀，大小写不敏感） |
| `src/dict-runner.js` | 加载 [ODH/src/dict/encn_Collins.js](ODH/src/dict/encn_Collins.js)（默认）；mock `api.fetch` + `DOMParser` |
| `src/note-builder.js` | 组装 `notedef`（对齐 [frontend.js `api_addNote`](ODH/src/fg/js/frontend.js)：`definition = css + definitions[0]`） |
| `src/format-note.js` | 从 [backend.js `formatNote`](ODH/src/bg/js/backend.js) 移植字段映射 |
| `src/ankiconnect.js` | 从 [ankiconnect.js](ODH/src/bg/js/ankiconnect.js) 移植，`fetch` 替代 jQuery |
| `config.example.json` | deck / note type / 字段名 / 词典 / tags 示例 |

## CLI 接口

```bash
# 单词文件 + 单本书
node src/cli.js --words data/week-13.md --book ~/books/story.pdf

# 多本 Book（按传入顺序搜索，取首次命中）
node src/cli.js --words words.txt --book a.pdf --book b.pdf

# 配置文件（Anki 字段映射、词典选择）
node src/cli.js --config odh.config.json --words week-13.csv --book story.pdf

# 仅预览不推送（终端摘要 + 可选 JSON 报告）
node src/cli.js --words words.txt --book story.pdf --dry-run --output report.json
```

**单词列表输入格式：**
- `.txt` — 每行一词
- `.csv` — 读取 `word` 列（兼容 [data/week-13.csv](data/week-13.csv)）
- `.md` — 提取 `## All words` 下的 `- word` 列表（兼容已有 KETPrepare 产出）

## 核心流程（每词）

1. **PDF 文本提取** — `pdfjs-dist` 加载每个 PDF，逐页 `getTextContent()`，拼接为带页码索引的全文
2. **例句定位** — 按 `--book` 传入顺序逐本搜索；在命中 Book 的文本中 regex 找首次出现，调用 `cutSentence(word, offset, sentence, maxcontext)` 生成 HTML 高亮句
3. **查词** — `dict-runner` eval ODH 词典 class，调用 `findTerm(word)`；取第一条 note 的第一条 definition（等同用户点第一个 `(+)`）
4. **制卡** — `formatNote(notedef)` → `AnkiConnect.addNote()`；`url` 设为 `file:///path/to/book.pdf#page=N`
5. **报告** — 书中未找到的词仍制卡（sentence/url 留空）；仅词典无释义时跳过；摘要写入 stderr
6. **Tag** — config 固定 tags + 从 Word List 文件名推断周标签（`week-13.csv` → `week-13`）

## 复用 ODH 的关键点

**词典脚本运行时环境**（`dict-runner.js`）：
```javascript
// 伪代码
global.api = {
  fetch: (url) => fetch(url).then(r => r.text()),
  locale: () => Promise.resolve('zh-CN'),
  deinflect: (word) => Promise.resolve(null),  // v1 可选
};
global.DOMParser = require('linkedom').DOMParser;
const script = fs.readFileSync('../ODH/src/dict/encn_Collins.js', 'utf8');
const DictClass = eval(`(${script})`);
const dict = new DictClass({ maxexample: 2 });
const notes = await dict.findTerm(word);
```

**卡片 payload** 与 ODH 完全一致（[backend.js L84-119](ODH/src/bg/js/backend.js)）：
- 默认 deck=`Default`, model=`Basic`, Front/Back 映射
- tags=`ODH`
- **Audio** 默认开启（英音 MP3，经 AnkiConnect 从有道下载）；config 可关闭或改字段名

## 配置项（`config.example.json`）

```json
{
  "deckname": "KET",
  "typename": "Basic",
  "expression": "Front",
  "definition": "Back",
  "sentence": "",
  "url": "",
  "tags": "ODH",
  "audio": "Front",
  "preferredaudio": "0",
  "dict": "encn_Collins",
  "maxcontext": 1,
  "maxexample": 2,
  "duplicate": true,
  "lookupDelayMs": 500,
  "ankiHost": "http://127.0.0.1:8765"
}
```

启用例句字段时，将 `sentence` 设为 Anki 模板中的字段名（如 `"Context"`），`url` 同理。

## 与 KETPrepare 词汇数据的衔接

可直接把已解析的周词汇作为输入：

```bash
node src/cli.js --words data/week-13.csv --book ~/books/ket-reader.pdf --config odh.config.json
```

## 边界情况

| 情况 | 处理 |
|------|------|
| 词在 Book 中未出现 | 仍制 Card，sentence 和 url 留空；记入报告 |
| 词形变化（running/run） | 按 Lemma 剥离常见后缀后匹配；不规则变形（ran/run）v2 再考虑 |
| PDF 扫描件无文字层 | 报错提示需 OCR 版 PDF |
| AnkiConnect 未运行 | 启动时 `version` 探测，失败则退出并提示 |
| 重复卡片 | 遵循 config `duplicate` 选项 |
| Dictionary 查词失败 | 重试 2 次（间隔 1s），仍失败则跳过该词（**Lookup Failure**），继续批量 |

## 验证方式

1. `--dry-run` 对 [data/week-13.csv](data/week-13.csv) + 一本含 ar 词汇的 PDF 预览 5 条 notedef JSON
2. Anki 打开 + AnkiConnect 插件 → 推送 3 张测试卡 → 检查 Front/Back/Context 渲染
3. 对比 ODH 浏览器扩展对同一词制卡，字段 HTML 应一致

## 不在 v1 范围

- Ankiweb 云端同步（仅 AnkiConnect）
- 浏览器 popup / 用户手动编辑 context
- OCR 扫描 PDF
- 内置 offline `collins.json`（需从 CRX 提取，后续可加）
