from __future__ import annotations

import argparse
import json
import random
import re
import sqlite3
import unicodedata
from collections import defaultdict
from pathlib import Path

# ひらがな・カタカナ・長音・漢字のみ（2〜8文字）を候補語とする
VALID_LEMMA_RE = re.compile(r"^[ぁ-んァ-ヶー一-龠々]{2,8}$")
# 動詞句・説明句（例: 「統治すること」「本から学ぶ」）を弾く簡易フィルタ
PHRASE_NOISE_RE = re.compile(r"(こと|もの|から|ため|ように|について|として|にする|になる)$")
# あまりに抽象的な上位概念（例: 「物」「行為」）から兄弟語を集めない上限
MAX_CHILDREN_PER_HYPERNYM = 80
TARGET_POS = ("n", "v", "a", "r")


def normalize_lemma(text: str) -> str:
    return unicodedata.normalize("NFKC", text).strip()


def is_valid_lemma(lemma: str) -> bool:
    return bool(VALID_LEMMA_RE.match(lemma)) and not bool(PHRASE_NOISE_RE.search(lemma))


def has_surface_overlap(a: str, b: str) -> bool:
    """表記が片方に含まれるだけの自明・重複ペアや長音揺れ（シナゴグ/シナゴーグ）を除外。"""
    if a == b or a in b or b in a:
        return True
    a_no_long = a.replace("ー", "")
    b_no_long = b.replace("ー", "")
    return a_no_long == b_no_long


def inspect_db(db_path: Path) -> None:
    conn = sqlite3.connect(db_path)
    print(f"=== DB Schema Check: {db_path} ===")
    for table in ("word", "sense", "synset_def", "synset_ex", "synlink"):
        try:
            cols = conn.execute(f"PRAGMA table_info({table})").fetchall()
            print(f"[{table}]", [(c[1], c[2]) for c in cols])
        except sqlite3.OperationalError as e:
            print(f"[{table}] 取得不可: {e}")

    print("\n[synlink link counts]")
    for link, cnt in conn.execute(
        "SELECT link, COUNT(*) FROM synlink GROUP BY link ORDER BY COUNT(*) DESC LIMIT 20"
    ):
        print(f"  {link}: {cnt}")

    print("\n[hype direction sample (synset1 --hype--> synset2)]")
    rows = conn.execute(
        """
        SELECT sl.synset1, d1.def, sl.synset2, d2.def
        FROM synlink sl
        LEFT JOIN synset_def d1 ON d1.synset = sl.synset1 AND d1.lang = 'jpn'
        LEFT JOIN synset_def d2 ON d2.synset = sl.synset2 AND d2.lang = 'jpn'
        WHERE sl.link = 'hype' AND d1.def IS NOT NULL AND d2.def IS NOT NULL
        LIMIT 3
        """
    ).fetchall()
    for s1, d1, s2, d2 in rows:
        print(f"  {s1} ({d1}) -> {s2} ({d2})")
    conn.close()


def load_wordnet(db_path: Path):
    conn = sqlite3.connect(db_path)
    conn.row_factory = sqlite3.Row

    word_to_synsets: dict[str, set[str]] = defaultdict(set)
    synset_to_lemmas: dict[str, list[str]] = defaultdict(list)
    synset_pos: dict[str, str] = {}

    query_words = """
        SELECT s.synset, w.lemma, w.pos
        FROM sense s
        JOIN word w ON s.wordid = w.wordid
        WHERE s.lang = 'jpn' AND w.lang = 'jpn'
    """
    for row in conn.execute(query_words):
        pos = row["pos"]
        if pos not in TARGET_POS:
            continue
        lemma = normalize_lemma(row["lemma"])
        if not is_valid_lemma(lemma):
            continue
        synset = row["synset"]
        synset_pos[synset] = pos
        word_to_synsets[lemma].add(synset)
        if lemma not in synset_to_lemmas[synset]:
            synset_to_lemmas[synset].append(lemma)

    # 日本語定義文（synset_def）
    synset_defs: dict[str, list[str]] = defaultdict(list)
    for row in conn.execute("SELECT synset, def FROM synset_def WHERE lang = 'jpn'"):
        text = row["def"].strip()
        if text:
            synset_defs[row["synset"]].append(text)

    # 日本語例文（DB版によって欠落 or 列名が異なるためガード）
    synset_exs: dict[str, list[str]] = defaultdict(list)
    try:
        for row in conn.execute("SELECT synset, def FROM synset_ex WHERE lang = 'jpn'"):
            text = row["def"].strip()
            if text:
                synset_exs[row["synset"]].append(text)
    except sqlite3.OperationalError:
        pass

    # 上位/下位概念グラフと類似リンク（sim 等はダミーから除外するために保持）
    hypernyms: dict[str, set[str]] = defaultdict(set)
    hyponyms: dict[str, set[str]] = defaultdict(set)
    similar_synsets: dict[str, set[str]] = defaultdict(set)

    for row in conn.execute("SELECT synset1, synset2, link FROM synlink"):
        s1, s2, link = row["synset1"], row["synset2"], row["link"]
        if link == "hype":
            hypernyms[s1].add(s2)
            hyponyms[s2].add(s1)
        elif link in ("sim", "also", "attr"):
            similar_synsets[s1].add(s2)
            similar_synsets[s2].add(s1)

    conn.close()
    return (
        word_to_synsets,
        synset_to_lemmas,
        synset_pos,
        synset_defs,
        synset_exs,
        hypernyms,
        hyponyms,
        similar_synsets,
    )


def collect_distractors(
    synset: str,
    pos: str,
    prompt_word: str,
    answer_word: str,
    word_to_synsets: dict[str, set[str]],
    synset_to_lemmas: dict[str, list[str]],
    synset_pos: dict[str, str],
    hypernyms: dict[str, set[str]],
    hyponyms: dict[str, set[str]],
    similar_synsets: dict[str, set[str]],
    limit: int = 8,
) -> list[str]:
    """同品詞の兄弟概念（co-hyponym）を優先して誤答候補を集める。

    二重正解を避けるため、以下を除外する:
    - 出題語・正解語と synset を共有する語
    - 出題語・正解語の所属 synset から sim/also/attr で隣接する概念の語
    - 表記が部分一致・重複する語
    """
    base_synsets = word_to_synsets[prompt_word] | word_to_synsets[answer_word]
    forbidden_synsets: set[str] = set(base_synsets)
    for bs in base_synsets:
        forbidden_synsets.update(similar_synsets.get(bs, ()))

    neighbor_synsets: set[str] = set()
    for h in hypernyms.get(synset, ()):
        children = hyponyms.get(h, ())
        if len(children) <= MAX_CHILDREN_PER_HYPERNYM:
            neighbor_synsets.update(children)
    neighbor_synsets.difference_update(forbidden_synsets)

    candidates: list[str] = []
    seen: set[str] = {prompt_word, answer_word}
    for ns in neighbor_synsets:
        if synset_pos.get(ns) != pos:
            continue
        for lemma in synset_to_lemmas.get(ns, ()):
            if lemma in seen:
                continue
            if word_to_synsets[lemma] & forbidden_synsets:
                continue
            if has_surface_overlap(lemma, prompt_word) or has_surface_overlap(lemma, answer_word):
                continue
            candidates.append(lemma)
            seen.add(lemma)

    random.shuffle(candidates)
    return candidates[:limit]


def extract(db_path: Path, out_path: Path, seed: int = 42) -> None:
    random.seed(seed)
    (
        word_to_synsets,
        synset_to_lemmas,
        synset_pos,
        synset_defs,
        synset_exs,
        hypernyms,
        hyponyms,
        similar_synsets,
    ) = load_wordnet(db_path)

    out_path.parent.mkdir(parents=True, exist_ok=True)
    count = 0

    with out_path.open("w", encoding="utf-8") as f:
        for synset, lemmas in synset_to_lemmas.items():
            defs = synset_defs.get(synset, [])
            if not defs:
                continue

            pos = synset_pos[synset]
            # 表記重複のない類義語ペア候補（必ずペアのまま取り出す）
            unique_pairs: list[tuple[str, str]] = []
            for i in range(len(lemmas)):
                for j in range(i + 1, len(lemmas)):
                    if not has_surface_overlap(lemmas[i], lemmas[j]):
                        unique_pairs.append((lemmas[i], lemmas[j]))

            if unique_pairs:
                prompt_word, syn_word = unique_pairs[0]
                distractors = collect_distractors(
                    synset,
                    pos,
                    prompt_word,
                    syn_word,
                    word_to_synsets,
                    synset_to_lemmas,
                    synset_pos,
                    hypernyms,
                    hyponyms,
                    similar_synsets,
                )
            else:
                prompt_word = lemmas[0]
                syn_word = None
                distractors = []

            record = {
                "synsetId": synset,
                "pos": pos,
                "lemmas": lemmas[:10],
                "promptCandidate": prompt_word,
                "synonymCandidate": syn_word,
                "distractorCandidates": distractors,
                "defs": defs[:3],
                "examples": synset_exs.get(synset, [])[:2],
                "polysemyCount": len(word_to_synsets[prompt_word]),
            }
            f.write(json.dumps(record, ensure_ascii=False) + "\n")
            count += 1

    print(f"抽出完了: {count} synsets -> {out_path}")


def main() -> None:
    parser = argparse.ArgumentParser(description="日本語 WordNet (wnjpn.db) 候補抽出")
    parser.add_argument("--db", type=Path, default=Path("raw/wnjpn.db"))
    parser.add_argument("--out", type=Path, default=Path("work/01_candidates.jsonl"))
    parser.add_argument("--seed", type=int, default=42)
    parser.add_argument("--inspect", action="store_true", help="テーブル構造とlink件数のみ確認")
    args = parser.parse_args()

    if not args.db.exists():
        raise SystemExit(f"DBファイルが見つかりません: {args.db}")

    if args.inspect:
        inspect_db(args.db)
        return

    extract(args.db, args.out, seed=args.seed)


if __name__ == "__main__":
    main()
