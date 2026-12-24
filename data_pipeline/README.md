# data_pipeline

日本語 WordNet（`wn-ja v1.1` / `wnjpn.db`）から候補を抽出し、スプレッドシート等で人手レビューした問題だけを `public/questions/` の静的 JSON と `manifest.json` へ出力するオフラインパイプラインです。

## セットアップ

```bash
cd data_pipeline
python3 -m venv .venv
source .venv/bin/activate
pip install "pydantic>=2.7,<3"
```

## 事前準備

1. 日本語 WordNet（SQLite版 `wnjpn.db`）を `data_pipeline/raw/wnjpn.db` に配置します（`.gitignore` 対象のため Git には入りません）。
2. 初回のみ、スキーマと `synlink` の種別・`hype` の向きを確認します。

```bash
python src/01_extract_wordnet.py --inspect
```

## 実行手順

```bash
# 1. WordNet から概念・類義語・兄弟概念の誤答候補を抽出
python src/01_extract_wordnet.py

# 2. 難易度仮分類・多義語フィルタ（まずは各100件など小さく試す）
python src/02_score_difficulty.py --limit-per-diff 100 --require-synonym

# 3. 0円ルール生成でドラフト＆レビューCSVを作成（IDはここで採番・固定）
python src/03_generate_drafts.py --limit 60

# 4. work/04_review.csv をスプレッドシート等で編集し、採用分を status=approved にする
#    ※ 読み仮名 (reading)・二重正解・meaning 問題の意味文リライト・対義語追加もここで行う

# 5. Pydantic 検証して ../public/questions/*.json + manifest.json を生成
python src/04_build_static_json.py --version 2026.12.2
```

## 運用メモ

- `id` は一度発行したら変更しない（空欄のままだとビルドエラーになります）。
- 問題数・ボス数不足の警告もエラー化したい場合は `--strict` を付けます。
- 静的 JSON を更新したら必ず `--version`（`datasetVersion`）を上げてください（Cloudflare のキャッシュ不整合対策）。
