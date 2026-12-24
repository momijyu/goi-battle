from __future__ import annotations

import argparse
import csv
import json
import random
import re
from pathlib import Path

KANJI_RE = re.compile(r"[一-龠々]")
KATAKANA_ONLY_RE = re.compile(r"^[ァ-ヶー]+$")
HIRAGANA_ONLY_RE = re.compile(r"^[ぁ-んー]+$")


def load_difficulty_dict(csv_path: Path | None) -> dict[str, str]:
    """任意の外部辞書 CSV (lemma, level) を読み込み normal / hard に写像する。"""
    if not csv_path or not csv_path.exists():
        return {}
    mapping: dict[str, str] = {}
    with csv_path.open("r", encoding="utf-8-sig", newline="") as f:
        for row in csv.DictReader(f):
            lemma = (row.get("lemma") or "").strip()
            level = (row.get("level") or "").strip().lower()
            if not lemma:
                continue
            if level in ("normal", "easy", "basic", "初級", "中級"):
                mapping[lemma] = "normal"
            elif level in ("hard", "advanced", "上級"):
                mapping[lemma] = "hard"
    return mapping


def estimate_difficulty(record: dict, ext_dict: dict[str, str]) -> tuple[str, str]:
    word = record["promptCandidate"]
    if word in ext_dict:
        return ext_dict[word], "dict"

    # 簡易フォールバック（最終判定は 04_review.csv で人手調整）
    kanji_count = len(KANJI_RE.findall(word))
    if KATAKANA_ONLY_RE.match(word) or HIRAGANA_ONLY_RE.match(word):
        return "normal", "heuristic_kana"
    if len(word) == 2 and kanji_count == 2:
        # 二字漢語は辞書なしだと難度判定しにくいため、定義文の簡潔さも軽く加味
        first_def = record["defs"][0] if record.get("defs") else ""
        if len(first_def) <= 22:
            return "normal", "heuristic_short_def"
        return "hard", "heuristic_kanji2"
    if kanji_count >= 3:
        return "hard", "heuristic_kanji3plus"
    return "normal", "heuristic_default"


def main() -> None:
    parser = argparse.ArgumentParser(description="候補語彙の難易度仮分類・ノイズ絞り込み")
    parser.add_argument("--inp", type=Path, default=Path("work/01_candidates.jsonl"))
    parser.add_argument("--out", type=Path, default=Path("work/02_scored.jsonl"))
    parser.add_argument("--dict", type=Path, dest="dict_path", default=Path("raw/difficulty_dict.csv"))
    parser.add_argument("--max-polysemy", type=int, default=6, help="多義語除外の閾値")
    parser.add_argument("--limit-per-diff", type=int, default=0, help="0なら全件、正数なら各難易度を上限で抽出")
    parser.add_argument("--require-synonym", action="store_true", help="類義語+誤答候補3件以上のみ残す")
    parser.add_argument("--seed", type=int, default=42)
    args = parser.parse_args()

    random.seed(args.seed)
    ext_dict = load_difficulty_dict(args.dict_path)
    buckets: dict[str, list[dict]] = {"normal": [], "hard": []}

    skipped_polysemy = 0
    skipped_synonym = 0

    with args.inp.open("r", encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if not line:
                continue
            rec = json.loads(line)
            if rec.get("polysemyCount", 1) > args.max_polysemy:
                skipped_polysemy += 1
                continue
            if args.require_synonym:
                if not rec.get("synonymCandidate") or len(rec.get("distractorCandidates", [])) < 3:
                    skipped_synonym += 1
                    continue

            diff, reason = estimate_difficulty(rec, ext_dict)
            rec["estimatedDifficulty"] = diff
            rec["difficultyReason"] = reason
            buckets[diff].append(rec)

    selected: list[dict] = []
    for diff in ("normal", "hard"):
        items = buckets[diff]
        # 類義語と誤答候補が揃っている良質な候補を先に並べる
        items.sort(
            key=lambda r: (
                1 if r.get("synonymCandidate") and len(r.get("distractorCandidates", [])) >= 3 else 0,
                -r.get("polysemyCount", 1),
                random.random(),
            ),
            reverse=True,
        )
        if args.limit_per_diff > 0:
            items = items[: args.limit_per_diff]
        selected.extend(items)
        print(f"  {diff}: {len(items)} 件")

    args.out.parent.mkdir(parents=True, exist_ok=True)
    with args.out.open("w", encoding="utf-8") as f:
        for rec in selected:
            f.write(json.dumps(rec, ensure_ascii=False) + "\n")

    print(
        f"仕分け完了: 合計 {len(selected)} 件 -> {args.out} "
        f"(多義語除外={skipped_polysemy}, 類義語不足除外={skipped_synonym})"
    )


if __name__ == "__main__":
    main()
