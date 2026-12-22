# -*- coding: utf-8 -*-
"""Tạo questions.js từ file 300cau.md.

Chạy:  python tools/build_data.py
Không cần cài thêm thư viện.
"""
from __future__ import annotations

import json
import re
import sys
from pathlib import Path

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")

ROOT = Path(__file__).resolve().parent.parent
SOURCE = ROOT / "300cau.md"
TARGET = ROOT / "questions.js"

Q_RE = re.compile(r"^\*\*Câu\s+(\d+)\.\*\*\s*(.+)$")
OPT_RE = re.compile(r"^([ABCD])\.\s+(.+)$")
CHAPTER_RE = re.compile(
    r"^##\s+PHẦN\s+(\d+):\s+CHƯƠNG\s+(\d+)\s*[-–]\s*(.+?)\s*\(Câu\s+(\d+)\s*[-–]\s*(?:Câu\s+)?(\d+)\)\s*$"
)
SECTION_RE = re.compile(
    r"^###\s+(\d+)\.(\d+)\.\s*(.+?)\s*\(Câu\s+(\d+)\s*[-–]\s*(\d+)\)\s*$"
)

# Thông tin trình bày cho từng chương (nội dung câu hỏi vẫn lấy 100% từ file .md)
CHAPTER_META = {
    1: {
        "name": "Máy vi tính & Hệ điều hành",
        "shortName": "Máy vi tính & HĐH",
        "theme": "blue",
        "icon": "monitor",
        "description": "Khái niệm cơ bản, Windows 10, File Explorer và Recycle Bin.",
    },
    2: {
        "name": "Microsoft Word 2016",
        "shortName": "Word 2016",
        "theme": "orange",
        "icon": "document",
        "description": "Gõ tiếng Việt, soạn thảo, định dạng văn bản, bảng biểu và in ấn.",
    },
    3: {
        "name": "Microsoft Excel 2016",
        "shortName": "Excel 2016",
        "theme": "teal",
        "icon": "sheet",
        "description": "Bảng tính, công thức, hàm toán học, thống kê, ngày, logic và tìm kiếm.",
    },
}


def strip_line(line: str) -> str:
    return line.rstrip().rstrip("\u00a0").rstrip()


def parse_answers(lines: list[str]) -> dict[int, str]:
    answers: dict[int, str] = {}
    for line in lines:
        if not line.strip().startswith("|"):
            continue
        cells = [c.strip() for c in line.strip().strip("|").split("|")]
        for i in range(0, len(cells) - 1, 2):
            number, letter = cells[i], cells[i + 1]
            if number.isdigit() and letter in {"A", "B", "C", "D"}:
                answers[int(number)] = letter
    return answers


def main() -> None:
    text = SOURCE.read_text(encoding="utf-8")
    lines = [strip_line(line) for line in text.splitlines()]

    answer_start = next(
        i
        for i, line in enumerate(lines)
        if line.startswith("## ") and "ĐÁP ÁN" in line.upper()
    )
    body = lines[:answer_start]
    answers = parse_answers(lines[answer_start:])

    chapters: dict[int, dict] = {}
    sections: dict[str, dict] = {}
    questions: list[dict] = []
    current_chapter: int | None = None
    current_section: str | None = None
    current_question: dict | None = None

    for line_no, line in enumerate(body, start=1):
        if not line or line == "---":
            continue

        chapter_match = CHAPTER_RE.match(line)
        if chapter_match:
            part_no, chapter_no, _raw_name, start, end = chapter_match.groups()
            chapter_no, start, end = int(chapter_no), int(start), int(end)
            assert int(part_no) == chapter_no, f"Dòng {line_no}: số phần != số chương"
            meta = CHAPTER_META.get(chapter_no, {})
            chapters[chapter_no] = {
                "id": chapter_no,
                "code": f"Chương {chapter_no:02d}",
                "name": meta.get("name", f"Chương {chapter_no}"),
                "shortName": meta.get("shortName", f"Chương {chapter_no}"),
                "theme": meta.get("theme", "blue"),
                "icon": meta.get("icon", "document"),
                "description": meta.get("description", ""),
                "from": start,
                "to": end,
                "count": 0,
                "sections": [],
            }
            current_chapter = chapter_no
            current_section = None
            current_question = None
            continue

        section_match = SECTION_RE.match(line)
        if section_match:
            ch_no, sec_no, name, start, end = section_match.groups()
            ch_no, start, end = int(ch_no), int(start), int(end)
            assert current_chapter == ch_no, f"Dòng {line_no}: chuyên đề không thuộc chương hiện tại"
            section_id = f"{ch_no}.{int(sec_no)}"
            section = {
                "id": section_id,
                "number": section_id,
                "name": name.strip(),
                "from": start,
                "to": end,
                "count": 0,
            }
            sections[section_id] = section
            chapters[ch_no]["sections"].append(section)
            current_section = section_id
            current_question = None
            continue

        if line.startswith("## ") or line.startswith("### ") or line.startswith("# "):
            continue

        q_match = Q_RE.match(line)
        if q_match:
            number, prompt = q_match.groups()
            assert current_chapter is not None and current_section is not None, (
                f"Dòng {line_no}: câu hỏi nằm ngoài chương/chuyên đề"
            )
            current_question = {
                "id": int(number),
                "chapter": current_chapter,
                "section": current_section,
                "prompt": prompt.strip(),
                "options": {},
            }
            questions.append(current_question)
            continue

        opt_match = OPT_RE.match(line)
        if opt_match and current_question is not None:
            letter, option_text = opt_match.groups()
            assert letter not in current_question["options"], (
                f"Dòng {line_no}: trùng đáp án {letter} ở câu {current_question['id']}"
            )
            current_question["options"][letter] = option_text.strip()
            continue

        # Bỏ qua phần mô tả/bold ở đầu tài liệu.
        if line.startswith("**") and current_question is None:
            continue

        raise ValueError(f"Dòng {line_no} không nhận dạng được: {line!r}")

    # ===== Kiểm tra dữ liệu =====
    assert len(questions) == 300, f"Cần 300 câu, đang có {len(questions)}"
    expected_numbers = list(range(1, 301))
    assert [q["id"] for q in questions] == expected_numbers, "Số thứ tự câu hỏi bị lệch"

    for q in questions:
        assert list(q["options"].keys()) == ["A", "B", "C", "D"], (
            f"Câu {q['id']} không đủ 4 đáp án A-D"
        )
        assert q["id"] in answers, f"Thiếu đáp án cho câu {q['id']}"
        q["answer"] = answers[q["id"]]
        assert q["answer"] in q["options"], f"Đáp án câu {q['id']} không hợp lệ"
        if not (q["prompt"] and all(q["options"].values())):
            raise AssertionError(f"Câu {q['id']} có nội dung rỗng")

    by_id = {ch["id"]: ch for ch in chapters.values()}
    assert sorted(by_id) == [1, 2, 3]
    for ch in by_id.values():
        ch_questions = [q for q in questions if q["chapter"] == ch["id"]]
        assert ch_questions, f"Chương {ch['id']} không có câu hỏi"
        assert [q["id"] for q in ch_questions] == list(range(ch["from"], ch["to"] + 1)), (
            f"Câu hỏi chương {ch['id']} không liên tục"
        )
        ch["count"] = len(ch_questions)
        for sec in ch["sections"]:
            sec["count"] = sum(1 for q in ch_questions if q["section"] == sec["id"])
            assert sec["count"] > 0, f"Chuyên đề {sec['id']} rỗng"
        assert ch["sections"], f"Chương {ch['id']} thiếu chuyên đề"
    assert len(sections) == 9, f"Cần 9 chuyên đề, đang có {len(sections)}"

    # Gắn tên chuyên đề vào từng câu để hiển thị nhanh
    for q in questions:
        q["sectionName"] = sections[q["section"]]["name"]

    data = {
        "meta": {
            "title": "Bộ 300 câu hỏi trắc nghiệm ôn tập Tin học đại cương",
            "shortTitle": "Tin học đại cương",
            "totalQuestions": len(questions),
            "totalChapters": len(chapters),
            "totalSections": len(sections),
            "source": "300cau.md",
        },
        "chapters": [by_id[i] for i in sorted(by_id)],
        "sections": [sections[k] for k in sorted(sections, key=lambda s: tuple(map(int, s.split("."))))],
        "questions": questions,
    }

    js = (
        "// TỰ ĐỘNG TẠO từ 300cau.md bằng tools/build_data.py — không sửa trực tiếp file này.\n"
        "// Chạy lại: python tools/build_data.py\n"
        "window.QUIZ_DATA = "
        + json.dumps(data, ensure_ascii=False, indent=2)
        + ";\n"
    )
    TARGET.write_text(js, encoding="utf-8", newline="\n")

    print(f"Đã tạo {TARGET.name}: {len(questions)} câu, {len(chapters)} chương, {len(sections)} chuyên đề.")
    for ch in data["chapters"]:
        secs = ", ".join(f"{s['id']} ({s['count']})" for s in ch["sections"])
        print(f"  Chương {ch['id']}: {ch['count']} câu — {secs}")
    print(f"  Dung lượng: {TARGET.stat().st_size:,} bytes")


if __name__ == "__main__":
    main()
