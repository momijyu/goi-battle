from __future__ import annotations

import argparse
import csv
import json
from pathlib import Path

REVIEW_COLUMNS = [
    "id",
    "status",
    "reviewer_note",
    "difficulty",
    "stage_id",
    "role",
    "type",
    "relation_type",
    "pos",
    "target_word",
    "reading",
    "prompt",
    "choice_1",
    "choice_1_reading",
    "choice_2",
    "choice_2_reading",
    "choice_3",
    "choice_3_reading",
    "choice_4",
    "choice_4_reading",
    "answer_idx",
    "explanation",
    "time_limit_ms",
    "tags",
    "source_kind",
    "synset_id",
    "rewritten_by",
    "alt_lemmas",
]

PREFIX_MAP = {"meaning": "mean", "relation": "rel", "fill_blank": "fill"}


def clip_text(text: str, max_len: int) -> str:
    text = " ".join(text.split())
    if len(text) <= max_len:
        return text
    return text[: max_len - 1] + "…"


def next_id(diff: str, q_type: str, counters: dict[str, int]) -> str:
    d_prefix = "n" if diff == "normal" else "h"
    t_prefix = PREFIX_MAP[q_type]
    key = f"{d_prefix}_{t_prefix}"
    counters[key] = counters.get(key, 0) + 1
    return f"{key}_{counters[key]:04d}"


def build_rule_drafts(rec: dict, counters: dict[str, int]) -> list[dict]:
    diff = rec["estimatedDifficulty"]
    stage_id = "normal_s1" if diff == "normal" else "hard_s1"
    word = rec["promptCandidate"]
    defs = rec.get("defs") or []
    syn = rec.get("synonymCandidate")
    distractors = rec.get("distractorCandidates") or []
    alt_lemmas = " / ".join(rec.get("lemmas") or [])
    explanation = clip_text(defs[0], 80) if defs else ""
    drafts: list[dict] = []

    # C（類義語）: 類義語 + 誤答3件が揃っていればAPIゼロでそのまま下書き化
    if syn and len(distractors) >= 3:
        drafts.append(
            {
                "id": next_id(diff, "relation", counters),
                "status": "draft",
                "reviewer_note": "読み仮名と二重正解チェック要",
                "difficulty": diff,
                "stage_id": stage_id,
                "role": "normal",
                "type": "relation",
                "relation_type": "synonym",
                "pos": rec["pos"],
                "target_word": word,
                "reading": "",
                "prompt": f"「{word}」と意味が最も近い語はどれ？",
                "choice_1": syn,
                "choice_1_reading": "",
                "choice_2": distractors[0],
                "choice_2_reading": "",
                "choice_3": distractors[1],
                "choice_3_reading": "",
                "choice_4": distractors[2],
                "choice_4_reading": "",
                "answer_idx": "1",
                "explanation": explanation,
                "time_limit_ms": "8000" if diff == "normal" else "10000",
                "tags": "類義語",
                "source_kind": "wordnet",
                "synset_id": rec["synsetId"],
                "rewritten_by": "rule",
                "alt_lemmas": alt_lemmas,
            }
        )

    return drafts


def main() -> None:
    parser = argparse.ArgumentParser(description="下書きJSONLとレビューCSVの生成（ルール生成モード）")
    parser.add_argument("--inp", type=Path, default=Path("work/02_scored.jsonl"))
    parser.add_argument("--out-jsonl", type=Path, default=Path("work/03_drafts.jsonl"))
    parser.add_argument("--out-csv", type=Path, default=Path("work/04_review.csv"))
    parser.add_argument("--limit", type=int, default=40, help="生成するドラフト件数の上限（0で全件）")
    args = parser.parse_args()

    counters: dict[str, int] = {}
    rows: list[dict] = []

    with args.inp.open("r", encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if not line:
                continue
            rec = json.loads(line)
            for draft in build_rule_drafts(rec, counters):
                rows.append(draft)
                if args.limit > 0 and len(rows) >= args.limit:
                    break
            if args.limit > 0 and len(rows) >= args.limit:
                break

    args.out_jsonl.parent.mkdir(parents=True, exist_ok=True)
    with args.out_jsonl.open("w", encoding="utf-8") as f:
        for row in rows:
            f.write(json.dumps(row, ensure_ascii=False) + "\n")

    args.out_csv.parent.mkdir(parents=True, exist_ok=True)
    with args.out_csv.open("w", encoding="utf-8-sig", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=REVIEW_COLUMNS)
        writer.writeheader()
        writer.writerows(rows)

    print(f"ドラフト生成完了: {len(rows)} 件 -> {args.out_jsonl}, {args.out_csv}")
    print("※ 意味当て(meaning)や読み仮名・対義語は 04_review.csv 上で追記・整形してください。")


if __name__ == "__main__":
    main()
