# Node.js CLI reuses ODH dictionary scripts via eval

KETPrepare 的批量制卡 CLI 选用 Node.js，并在运行时 `eval` 加载 [ODH/src/dict/](../ODH/src/dict/) 下的词典脚本（默认 `encn_Collins.js`），用 `linkedom` 提供 `DOMParser`、`fetch` 替代浏览器 `api.fetch`。

**考虑过 Python（pymupdf 抽 PDF + 重写有道抓取）**，但 ODH 已有 20+ 词典脚本且 HTML 释义格式与 Anki 字段深度耦合；在 Node 中复用可保证 CLI 卡片与浏览器扩展一致，避免维护两套释义渲染逻辑。代价是依赖 `eval` 和 DOM 模拟，换语言栈成本高。

**Status:** accepted
