# KETPrepare

KET 英语词汇学习准备工具集：从教材文档解析周词汇，结合阅读材料与词典释义批量生成 Anki 卡片。

## Language

**Word List**:
一份待学习的单词集合，通常按周组织（如 week-13），作为制卡的输入清单。
_Avoid_: 词表, vocabulary file

**Corpus**:
多本 epub 预导入的 SQLite 索引库，按 Lemma 查 Sentence；制卡时通过 `--corpus` 指定。
_Avoid_: 语料库, database, 索引库

**Book**:
一本或多本 **PDF** 阅读材料；多本时按传入顺序搜索，取首次命中。不含 epub/Corpus。
_Avoid_: 文档, 书籍文件

**Card**:
一张 Anki 笔记，对应 Word List 中的一个单词；无论是否在 Book 中找到例句都会创建。
_Avoid_: 卡片, note, flashcard

**Expression**:
Card 正面显示的单词，始终取 Word List 原词，不用 Dictionary 返回的 headword 替换。
_Avoid_: 词头, headword, front

**Sentence**:
单词在 **Book** 或 **Corpus** 中首次命中位置的上下文句，高亮实际匹配词形；未找到则留空。Corpus 来源时在句末追加书名与章节后缀；Book 来源时 url 字段填 PDF 页码链接。
_Avoid_: 例句, context, 上下文

**Definition**:
来自 ODH 词典脚本的 HTML 释义，每张 Card 取第一条释义。
_Avoid_: 解释, 翻译, meaning

**Field Mapping**:
Card 各内容到 Anki 字段名的映射规则，与 ODH 扩展选项页一致；未映射的字段不写入 Anki。
_Avoid_: 字段配置, note fields

**Dictionary**:
提供 Definition 的 ODH 词典脚本；默认 `encn_Collins`，可通过配置切换其他脚本。
_Avoid_: 词典, dict, 查词源

**Lemma**:
Word List 中单词的词根形式；Book 搜索时剥离 -ing/-ed/-s/-es 等常见后缀变形后再匹配。
_Avoid_: 词干, stem, deinflect

**Audio**:
Card 附带的英音 MP3，通过 AnkiConnect 从有道下载；v1 默认开启。
_Avoid_: 发音, 语音, pronunciation

**Tag**:
Anki 卡片标签；包含 config 固定 tags + 从 Word List 文件名自动推断的周标签（如 `week-13`）。
_Avoid_: 标签, label

**Lookup Failure**:
Dictionary 查词失败（超时/限流）的单词；重试 2 次后跳过，不制 Card，记入最终报告。
_Avoid_: 查词失败, dict error

**Backfill**:
扫描现有 Deck 中 Card 的缺失字段并补全；支持 Sentence、Sentence Audio、Word Audio 三个维度的填补。不以 Card 是否"完整"为前提——逐字段检测，能补则补。
_Avoid_: 修复, repair, 补全

**Word Audio**:
单词级别的发音 MP3，来自 Dictionary 查词结果的音频 URL。对应 Anki 的 `audio` 字段。
_Avoid_: 单词发音, 词音

**Sentence Audio**:
句子级别的 TTS MP3，由本地语音合成生成。以 `[sound:...]` 形式追加在 `sentence` 字段末尾。
_Avoid_: 句子发音, 句音, 朗读
