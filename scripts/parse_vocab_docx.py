#!/usr/bin/env python3
"""Parse English vocabulary .docx files into per-week markdown and CSV."""

from __future__ import annotations

import argparse
import csv
import re
import zipfile
import xml.etree.ElementTree as ET
from dataclasses import dataclass, field
from pathlib import Path

W = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"

WEEK_RE = re.compile(r"Spelling List Week\s+(\d+)(?:\s*-\s*(\d+))?", re.I)
DAY_RE = re.compile(r"Day\s+(\d+)", re.I)
PATTERN_RE = re.compile(r"^(\d+)\.(.+)$")


@dataclass
class DayData:
    day: int
    words: list[str] = field(default_factory=list)


@dataclass
class SpellingWeek:
    week: int
    week_end: int | None = None
    title: str = ""
    days: dict[int, DayData] = field(default_factory=dict)
    patterns: list[str] = field(default_factory=list)

    @property
    def all_words(self) -> list[str]:
        seen: set[str] = set()
        out: list[str] = []
        for day in sorted(self.days):
            for word in self.days[day].words:
                if word not in seen:
                    seen.add(word)
                    out.append(word)
        return out


@dataclass
class PhonicsTable:
    title: str
    patterns: list[str]
    rows: list[list[str]]


def _cell_text(tc: ET.Element) -> str:
    return "".join(
        (node.text or "") + (node.tail or "") for node in tc.iter(f"{W}t")
    ).strip()


def _paragraph_text(p: ET.Element) -> str:
    return "".join(
        (node.text or "") + (node.tail or "") for node in p.iter(f"{W}t")
    ).strip()


def _split_words(text: str) -> list[str]:
    return [w for w in re.split(r"\s+", text.strip()) if w and w != "-"]


def _load_docx(path: Path) -> tuple[list[str], list[PhonicsTable]]:
    with zipfile.ZipFile(path) as zf:
        root = ET.fromstring(zf.read("word/document.xml"))

    paras = [_paragraph_text(p) for p in root.iter(f"{W}p")]

    tables: list[PhonicsTable] = []
    for tbl in root.iter(f"{W}tbl"):
        rows = [
            [_cell_text(tc) for tc in tr.findall(f"{W}tc")]
            for tr in tbl.findall(f"{W}tr")
        ]
        if not rows:
            continue
        patterns = [c for c in rows[0] if c]
        tables.append(PhonicsTable(title="", patterns=patterns, rows=rows[1:]))

    return paras, tables


def parse_spelling_weeks(paras: list[str]) -> list[SpellingWeek]:
    weeks: list[SpellingWeek] = []
    current: SpellingWeek | None = None
    current_day: int | None = None

    for text in paras:
        if not text or text == "-":
            continue

        week_match = WEEK_RE.match(text)
        if week_match:
            current = SpellingWeek(
                week=int(week_match.group(1)),
                week_end=int(week_match.group(2)) if week_match.group(2) else None,
                title=text,
            )
            weeks.append(current)
            current_day = None
            continue

        day_match = DAY_RE.match(text)
        if day_match and current is not None:
            current_day = int(day_match.group(1))
            current.days.setdefault(current_day, DayData(day=current_day))
            continue

        pattern_match = PATTERN_RE.match(text)
        if pattern_match and current is not None and current_day is None:
            current.patterns.append(text)
            continue

        if current is not None and current_day is not None:
            words = _split_words(text)
            day = current.days.setdefault(current_day, DayData(day=current_day))
            day.words.extend(words)

    return weeks


def parse_phonics_paragraphs(paras: list[str]) -> dict[str, list[str]]:
    """Extract flat word lists under 'Spelling List Week X-Y' + pattern headers."""
    sections: dict[str, list[str]] = {}
    current_key: str | None = None

    for text in paras:
        if not text or text == "-":
            continue
        if WEEK_RE.match(text):
            current_key = text
            sections.setdefault(current_key, [])
            continue
        if current_key and PATTERN_RE.match(text):
            sections[current_key].append(f"__pattern__:{text}")
            continue
        if current_key and not DAY_RE.match(text) and not WEEK_RE.match(text):
            if not PATTERN_RE.match(text):
                sections[current_key].extend(_split_words(text))

    return sections


def write_spelling_markdown(week: SpellingWeek, path: Path) -> None:
    range_label = (
        f"Weeks {week.week}–{week.week_end}"
        if week.week_end
        else f"Week {week.week}"
    )
    lines = [
        f"# {range_label}",
        "",
        f"- Title: `{week.title}`",
    ]
    if week.patterns:
        lines.append(f"- Patterns: {', '.join(week.patterns)}")
    lines.append(f"- Total words: {len(week.all_words)}")
    lines.append("")

    for day_num in sorted(week.days):
        day = week.days[day_num]
        lines.append(f"## Day {day_num}")
        lines.append("")
        lines.append(", ".join(day.words))
        lines.append("")

    lines.append("## All words")
    lines.append("")
    lines.extend(f"- {w}" for w in week.all_words)
    lines.append("")

    path.write_text("\n".join(lines), encoding="utf-8")


def write_spelling_csv(week: SpellingWeek, path: Path) -> None:
    with path.open("w", newline="", encoding="utf-8") as f:
        writer = csv.writer(f)
        writer.writerow(["week", "day", "word", "word_index", "title"])
        for day_num in sorted(week.days):
            for idx, word in enumerate(week.days[day_num].words, start=1):
                writer.writerow([week.week, day_num, word, idx, week.title])


def write_phonics_markdown(table: PhonicsTable, path: Path, label: str) -> None:
    lines = [
        f"# {label}",
        "",
        f"- Patterns: {', '.join(table.patterns)}",
        "",
        "## Words by row",
        "",
    ]
    cols = max((len(r) for r in table.rows), default=0)
    header = ["Row"] + table.patterns + [f"col{i}" for i in range(len(table.patterns), cols)]
    lines.append("| " + " | ".join(header[: cols + 1]) + " |")
    lines.append("| " + " | ".join(["---"] * (cols + 1)) + " |")

    all_words: list[str] = []
    seen: set[str] = set()
    for i, row in enumerate(table.rows, start=1):
        padded = row + [""] * (cols - len(row))
        for w in padded:
            if w and w not in seen:
                seen.add(w)
                all_words.append(w)
        lines.append("| " + " | ".join([str(i)] + padded) + " |")

    lines.extend(["", "## All words", ""])
    lines.extend(f"- {w}" for w in all_words)
    lines.append("")
    path.write_text("\n".join(lines), encoding="utf-8")


def write_phonics_csv(
    table: PhonicsTable, path: Path, week: int | None, lesson: str
) -> None:
    with path.open("w", newline="", encoding="utf-8") as f:
        writer = csv.writer(f)
        writer.writerow(["week", "lesson", "pattern", "row", "column", "word"])
        patterns = table.patterns
        for ri, row in enumerate(table.rows, start=1):
            for ci, word in enumerate(row):
                if not word:
                    continue
                pattern = patterns[ci] if ci < len(patterns) else ""
                lesson_num = ""
                pat = ""
                m = PATTERN_RE.match(pattern)
                if m:
                    lesson_num = m.group(1)
                    pat = m.group(2)
                writer.writerow(
                    [week or "", lesson_num or lesson, pat, ri, ci + 1, word]
                )


def parse_docx(path: Path) -> tuple[list[SpellingWeek], list[PhonicsTable], list[str]]:
    paras, tables = _load_docx(path)
    weeks = parse_spelling_weeks(paras)
    return weeks, tables, paras


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("docx", type=Path, help="Input .docx file")
    parser.add_argument(
        "-o",
        "--output-dir",
        type=Path,
        default=Path("data"),
        help="Output directory (default: data)",
    )
    args = parser.parse_args()

    weeks, tables, _ = parse_docx(args.docx)
    args.output_dir.mkdir(parents=True, exist_ok=True)

    written: list[str] = []

    for week in weeks:
        if not week.days:
            continue
        suffix = f"week-{week.week:02d}"
        md_path = args.output_dir / f"{suffix}.md"
        csv_path = args.output_dir / f"{suffix}.csv"
        write_spelling_markdown(week, md_path)
        write_spelling_csv(week, csv_path)
        written.append(
            f"{suffix}: {len(week.days)} days, {len(week.all_words)} words"
        )

    phonics_labels = ["lesson-67-ar", "lesson-68-er", "lesson-69-71-ir-or-ur"]
    for i, table in enumerate(tables):
        label = phonics_labels[i] if i < len(phonics_labels) else f"phonics-table-{i+1}"
        md_path = args.output_dir / f"{label}.md"
        csv_path = args.output_dir / f"{label}.csv"
        week_hint = {0: 13, 1: 14, 2: 16}.get(i)
        write_phonics_markdown(table, md_path, label.replace("-", " ").title())
        write_phonics_csv(table, csv_path, week_hint, table.patterns[0] if table.patterns else "")
        written.append(f"{label}: {len(table.rows)} rows")

    print(f"Parsed: {args.docx.name}")
    for line in written:
        print(f"  {line}")


if __name__ == "__main__":
    main()
