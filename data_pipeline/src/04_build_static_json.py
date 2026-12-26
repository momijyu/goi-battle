from __future__ import annotations

import argparse
import csv
import json
from collections import defaultdict
from datetime import datetime, timezone
from pathlib import Path

from pydantic import TypeAdapter, ValidationError
from schema import Manifest, Question, QuestionFile

question_adapter = TypeAdapter(Question)


def row_to_question(row: dict[str, str]) -> dict:
    q_id = (row.get("id") or "").strip()
    if not q_id:
        raise ValueError("id が空です。不変IDを 03_generate_drafts.py 等で採番してください")

    q_type = (row.get("type") or "").strip()
    diff = (row.get("difficulty") or "").strip()
    answer_idx = int((row.get("answer_idx") or "").strip())
    if answer_idx not in (1, 2, 3, 4):
        raise ValueError(f"[{q_id}] answer_idx は 1〜4 で指定してください: {answer_idx}")

    choices = []
    for i in range(1, 5):
        item: dict[str, str] = {
            "id": chr(ord("a") + i - 1),
            "text": (row.get(f"choice_{i}") or "").strip(),
        }
        reading = (row.get(f"choice_{i}_reading") or "").strip()
        if reading:
            item["reading"] = reading
        choices.append(item)

    payload: dict = {
        "id": q_id,
        "type": q_type,
        "difficulty": diff,
        "stageId": (row.get("stage_id") or "").strip(),
        "role": (row.get("role") or "normal").strip() or "normal",
        "pos": (row.get("pos") or "").strip(),
        "targetWord": (row.get("target_word") or "").strip(),
        "reading": (row.get("reading") or "").strip() or None,
        "prompt": (row.get("prompt") or "").strip(),
        "choices": choices,
        "answerId": chr(ord("a") + answer_idx - 1),
        "explanation": (row.get("explanation") or "").strip(),
        "timeLimitMs": (
            int(row["time_limit_ms"]) if (row.get("time_limit_ms") or "").strip() else None
        ),
        "tags": [t.strip() for t in (row.get("tags") or "").split(",") if t.strip()],
        "source": {
            "kind": (row.get("source_kind") or "wordnet").strip() or "wordnet",
            "synsetId": (row.get("synset_id") or "").strip() or None,
            "rewrittenBy": (row.get("rewritten_by") or "").strip() or None,
        },
    }
    if q_type == "relation":
        payload["relationType"] = (row.get("relation_type") or "").strip()
    return payload


def build(
    review_csv: Path,
    stages_json: Path,
    out_dir: Path,
    dataset_version: str | None = None,
    strict: bool = False,
) -> None:
    stages_cfg = json.loads(stages_json.read_text(encoding="utf-8"))
    if dataset_version:
        stages_cfg["datasetVersion"] = dataset_version
    stages_cfg["generatedAt"] = datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")

    manifest = Manifest.model_validate(stages_cfg)

    stage_lookup: dict[str, tuple[str, set[str], int]] = {}
    for diff, meta in manifest.difficulties.items():
        for st in meta.stages:
            if st.stageId in stage_lookup:
                raise SystemExit(f"stages.json 内で stageId が重複しています: {st.stageId}")
            stage_lookup[st.stageId] = (diff, set(st.allowedTypes), st.questionCount)

    by_diff: dict[str, list[Question]] = {"normal": [], "hard": [], "extreme": []}
    errors: list[str] = []
    warnings: list[str] = []
    seen_ids: set[str] = set()

    with review_csv.open("r", encoding="utf-8-sig", newline="") as f:
        for line_no, row in enumerate(csv.DictReader(f), start=2):
            if (row.get("status") or "").strip() != "approved":
                continue
            try:
                raw = row_to_question(row)
                q = question_adapter.validate_python(raw)
                if q.id in seen_ids:
                    raise ValueError(f"ID重複: {q.id}")
                if q.stageId not in stage_lookup:
                    raise ValueError(f"[{q.id}] 未定義の stageId: {q.stageId}")
                expected_diff, allowed_types, _ = stage_lookup[q.stageId]
                if q.difficulty != expected_diff:
                    raise ValueError(
                        f"[{q.id}] stageId={q.stageId} の難易度({expected_diff})と不一致({q.difficulty})"
                    )
                if q.type not in allowed_types:
                    raise ValueError(
                        f"[{q.id}] type={q.type} は stageId={q.stageId} の allowedTypes({sorted(allowed_types)}) に含まれません"
                    )
                seen_ids.add(q.id)
                by_diff[q.difficulty].append(q)
            except (ValueError, ValidationError) as e:
                errors.append(f"L{line_no}: {e}")

    if errors:
        print("バリデーションエラーを検出したため出力を中断しました:")
        for err in errors[:30]:
            print("  -", err)
        raise SystemExit(1)

    stage_buckets: dict[str, list[Question]] = defaultdict(list)
    for qs in by_diff.values():
        for q in qs:
            stage_buckets[q.stageId].append(q)

    for stage_id, (_, _, required_count) in sorted(stage_lookup.items()):
        qs = stage_buckets.get(stage_id, [])
        boss_count = sum(1 for q in qs if q.role == "boss")
        if len(qs) < required_count:
            warnings.append(f"{stage_id}: 問題数が {len(qs)} 問（必要数 {required_count} 問未満）")
        if boss_count < 1:
            warnings.append(f"{stage_id}: role='boss' が 0 問です（2問推奨）")
        elif boss_count < 2:
            warnings.append(f"{stage_id}: role='boss' が {boss_count} 問です（ボスHP2仕様なら2問以上推奨）")

    for w in warnings:
        print(f"[警告] {w}")
    if strict and warnings:
        print("--strict が指定されているため警告で中断しました。")
        raise SystemExit(1)

    out_dir.mkdir(parents=True, exist_ok=True)
    for diff in ("normal", "hard", "extreme"):
        qf = QuestionFile(
            datasetVersion=manifest.datasetVersion,
            difficulty=diff,
            questions=by_diff[diff],
        )
        out_path = out_dir / f"questions_{diff}.json"
        out_path.write_text(qf.model_dump_json(indent=2, exclude_none=True), encoding="utf-8")
        print(f"出力完了: {out_path} ({len(by_diff[diff])} 問)")

    manifest_path = out_dir / "manifest.json"
    manifest_path.write_text(manifest.model_dump_json(indent=2), encoding="utf-8")
    print(f"出力完了: {manifest_path} (version={manifest.datasetVersion})")


def main() -> None:
    parser = argparse.ArgumentParser(description="レビュー通過分の検証・静的JSON＆manifest出力")
    parser.add_argument("--review", type=Path, default=Path("work/04_review.csv"))
    parser.add_argument("--stages", type=Path, default=Path("config/stages.json"))
    parser.add_argument("--out", type=Path, default=Path("../public/questions"))
    parser.add_argument("--version", type=str, default=None, help="datasetVersion を上書き")
    parser.add_argument("--strict", action="store_true", help="警告（問題数・ボス数不足）でもエラー終了")
    args = parser.parse_args()
    build(args.review, args.stages, args.out, dataset_version=args.version, strict=args.strict)


if __name__ == "__main__":
    main()
