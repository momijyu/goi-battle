# goi-battle 設計・仕様書（統合版）

最終更新: 2026-12-26（本番稼働中：`https://goi-battle.momijyu.dev/` / `v2026.12.6` 計444問・全12ステージ）

---

## 1. プロジェクト概要

- **コンセプト**: 時間制限付き4択で敵を倒しながら語彙力を鍛える、擬似3D／ドット絵のステージクリア型Webゲーム（『漢字でGO!』風のテンポ感）。
- **想定環境**: PC（1〜4キー / テンキー対応）・スマホ（横長1列×4段、360px幅でスクロールなし）。
- **即プレイ導線**: トップ（`意味・類義・対義` / `文脈穴埋め` タブ切替）→ 難易度 → ステージ → バトル開始（最短2〜3タップ、ログイン不要）。
- **モード分離（実装済み）**: `manifest.json` の `allowedTypes` で **意味・類義・対義（各難易度3ステージ×44問）** と **文脈穴埋め（各難易度3ステージ×30問）** をタブで切り替え、`localStorage` に記憶。
- **重複回避（実装済み）**: ステージごとに直近出題 ID を `localStorage`（`goi-battle:recent-questions:v1`）に保持し、未出題を優先・一周後は最も古い問題から再出題する。
- **基本ルール（『漢字でGO!』方式）**:
  - 1ステージ = **敵10体撃破**（通常9体×各1問 + 10体目のボス1体×HP2＝計11問構成）。
  - **倒さないと次へ進まない**: 正解して撃破したときだけ次の敵へ進む。誤答・時間切れ時はライフ `-1`（0で敗退）となり、**同じ敵（同じ進行位置）に留まって別問題へ再挑戦**する。
    - 誤答時の差し替えは、ステージ内プールから**同じ陣の未使用問題**を優先取得する（予備が0問の小規模仮データ中のみ、同じ陣の最後尾へ回して選択肢を再シャッフル）。
  - **プレイヤーライフ**: **3**（不正解・時間切れともに -1。時間切れは敵の突進・強攻撃演出）。
  - **出題順の固定＋カットイン**: `意味当て → 類義語 → 対義語 → （穴埋め） → 最終決戦（ボス）` の順で自動整列。開始時と形式切り替わり時に約1.15秒の帯カットインを表示（タイマー停止、タップ／Enterでスキップ可）。陣ごとに背景・床グリッド・ボタン色を同期させる。
  - 正解: 極短ヒットストップ（50ms）→ クロス斬撃＋衝撃波＋ドット火花バースト（Canvas 2D）。回答速度で **`快撃!` → `電光石火!`（×2）→ `神速!!`（×2.5）**、コンボ加算、**5連撃以上で `ZONE`（床加速＋発光）**。
  - ボス戦（10体目・HP2）: 上部に `BOSS HP` バー（2マス）。1撃目は踏みとどまり被弾演出＋`あと 1 撃!`、2撃目で大爆発 `BOSS 撃破!`。
  - その場フィードバック: 不正解・時間切れ時に「お題（読み）→ 正解：〜 → 1行解説」を2段組で表示。1.9秒後に自動進行 or タップ/Enterで即スキップ。
  - リザルト: **丸い評価印ハンコ（`S / A / B / C`）** が上から降下着地＋衝撃リング＋クリア時は火花バースト。誤答リスト・最高スコア／最大コンボ更新バッジを表示。
- **難易度・形式別制限時間**:
  - `normal`（普通）: 日常会話・ニュース・仕事の基本語 / デフォルト **10,000ms**（`relation` は 8,000ms 目安、`meaning` は 10,000〜12,000ms 目安）
  - `hard`（難しい）: 評論文・硬質語・誤用しやすい語 / デフォルト **12,000〜15,000ms**（`relation` は 10,000ms 目安、`meaning` は 12,000〜15,000ms 目安）
  - 問題個別の `timeLimitMs` が指定されていれば優先。

### 出題形式と収録状況（`v2026.12.6`・計444問）

| 形式 | `type` | 収録数（普通 / 難しい） | 役割 |
|---|---|---|---|
| A. 意味当て | `meaning` | 各48問（`s1`〜`s3` × 16） | メイン柱①（短いフレーズ4択） |
| C. 類義語／対義語 | `relation` | 各60問（`s1`〜`s3` × 類義10・対義10） | スピード系・コンボ要素 |
| ボス（A/C混在） | `meaning`/`relation` | 各24問（`s1`〜`s3` × 8） | 10体目のボス戦（HP2・2問） |
| B. 文脈穴埋め | `fill_blank` | 各90問（`s4`〜`s6` × 通常24＋ボス6） | メイン柱②（`{{blank}}` 形式・エメラルド配色） |

配信サイズ（gzip）：`questions_normal.json` 約 28.7KB / `questions_hard.json` 約 29.4KB。

---

## 2. 技術構成・ロードマップ

| レイヤー | 採用技術 | 役割 |
|---|---|---|
| フロントエンド | React + Vite + TypeScript | 軽量SPA |
| UI・演出 | Tailwind CSS + Motion + Canvas 2D（CSS 3D） | 擬似3D背景・ドット絵・斬撃/シェイク演出（shadcn/ui 不採用） |
| 配信 | Cloudflare Workers（Static Assets） | アプリ本体および `public/questions/*.json` のCDN配信 |
| DB（書き込み） | Supabase（無料枠） | ランキング・戦績・将来対戦（フェーズ1は `localStorage` のみ） |
| 問題データ | 日本語 WordNet (`wn-ja v1.1`) + 最小限のLLM整形 + 人手レビュー | `data_pipeline/` でオフライン生成・検証 |

### ロードマップ
1. **フェーズ1（完了・公開中）**: 難易度→ステージ→10体討伐バトル、擬似3D＋ドット絵演出、A/C問題配信、WordNet パイプライン、Cloudflare Workers 本番デプロイ（`https://goi-battle.momijyu.dev/`）。
2. **フェーズ2（大部分完了）**:
   - [x] B（文脈穴埋め）3ステージ×難易度別の追加（計444問・タブ分離）
   - [x] 直近出題の回避制御（`localStorage` 履歴）
   - [x] Web Audio 効果音（SE）＆画面/勝利/敗北別 BGM（`src/lib/sound.ts`, `src/lib/bgm.ts`）
   - [x] 間違えた語彙一覧モーダル（`src/components/ReviewModal.tsx`）
   - [x] OGP 画像・ファビコン・iOS アイコン・リザルト共有ボタン（`src/lib/share.ts`）
   - [x] 間違えた語彙だけで再戦できる復習モード（弱点攻略バトル：正解で自動卒業）
   - [ ] 敵ドット絵の本番差し替え（任意）
3. **フェーズ3（必要になったら検討）**: URL シェアの非同期対戦、または Supabase ランキング／WebSocket 対戦（サーバー側の不正対策を含む）。

> **データ利用上の注意**: `JMdict / EDICT` は CC BY-SA 4.0（継承条件あり）のためフェーズ1では採用しない。`wn-ja v1.1`（BSD類似ライセンス）＋手元作成・LLM整形に絞り、クレジット表記を `manifest.json` の `licenseNotices` とアプリ内モーダルに載せる。

---

## 3. 静的JSON配信設計

```text
public/questions/
├── manifest.json          # スキーマ版・データ版・ステージ定義・ライセンス（最初に取得）
├── questions_normal.json  # 難易度「普通」の全問題
└── questions_hard.json    # 難易度「難しい」の全問題
```

- **難易度単位バンドル**: 1問約300〜450Bのため、各200〜500問でも gzip 約15〜40KB。ステージ切り替え待ちゼロ。2,000問超になったら `manifest.json` の `file` 参照先だけ `normal/stage_01.json` 形式へ変更。
- **キャッシュ不整合対策（重要）**: ファイル名にハッシュが付かないため、`manifest.json` は `Cache-Control: no-cache`（または短TTL）で配信し、フロント側は `fetch(`${entry.file}?v=${manifest.datasetVersion}`)` で取得してバージョンズレを防ぐ。
- **将来対戦対応**: フェーズ1〜2はクライアント判定のため `answerId` を含む。オンライン対戦等で不正対策が必要になった段階でのみ、`answerId` / `explanation` を Worker / Edge Function 側へ分離する。

---

## 4. JSONスキーマ & TypeScript 型定義

### 設計原則
- **`type` の Discriminated Union**: `meaning` / `fill_blank` / `relation` を1配列で扱う。
- **固定 `choice.id` と実行時シャッフル**: 正解判定は配列インデックスではなく `choice.id`（`"a"`〜`"d"`）。
- **不変の `id`**: 一度 `03_generate_drafts.py` で採番した `id` は固定（行追加・削除で変えない）。フェーズ2の弱点攻略・フェーズ3のURLシェアの前提。
- **文字数目安**: 選択肢 `<= 40` 文字（**推奨18〜22文字以内**、スマホ横書きで1〜2行に収まる長さ）、解説 `<= 80` 文字、出題語 `<= 24` 文字、問題文 `<= 120` 文字。
- **穴埋め統一**: `fill_blank` は `{{blank}}` をちょうど1つ含み、`answer` と `targetWord` の露出を禁止。
- **読み仮名（`reading`）方針**: `wn-ja` には読みが基本含まれないため、ドラフト整形時（AI支援＋人手確認）に付与し、解説表示や難語の補足に使う。

### UI・バトル制御・演出仕様（確定）

- **タイトル・ビジュアル**:
  - カスタム SVG ブロック体ロゴ（[GameLogo.tsx](file:///Users/kae/git_file/goi-battle2/src/components/GameLogo.tsx)）：`GOI`（水色）＋ `BATTLE`（赤）＋斜め斬撃。
  - 擬似3Dの暗い床グリッド背景＋ドット絵の敵（[EnemySprite.tsx](file:///Users/kae/git_file/goi-battle2/src/components/EnemySprite.tsx)、敵名は非表示・ボスのみ `BOSS` 表示）。
  - **お題は敵に重ねて表示**し、「〜の意味はどれ？」は出さず短い種別ラベル（`意味` / `類義語` / `対義語`）を敵頭上に配置。残り時間に連動して奥から手前へ拡大して迫る。
  - **残り5秒タイマー**: 通常時は非表示にし、残り5秒以下だけ赤いゲージ＋秒数＋微振動で警告（高さ固定でレイアウトズレ防止）。
- **4択レイアウト・ボタン**:
  - 敵＋お題のすぐ下、画面中央寄りに **横長1列×4段（番号 `1`〜`4` 固定、PCは `1〜4` キー対応）**。
  - 陣ごとの背景色になじむ **濃色ベベル＋見える立体底面（押すと沈む）＋左キーキャップ** に統一（SaaS枠線カード感・装飾の英字スモールラベル・末尾 `→` を排除）。
- **状態遷移・入力ガード仕様**:
  - フェーズ状態: `cutin` → `question` → `attack_anim` / `enemy_attack_anim` → `feedback` → `stage_clear` / `game_over`。
  - **二重発火防止**: `question` 状態から1回だけ遷移するガード。
  - **誤爆・連打防止**: 200ms の入力無効時間、`keydown` の `e.repeat` 無視。
  - **キー再利用バグ防止**: 選択肢 `<button>` には `key={`${attemptSeq}-${choice.id}`}` を付与し、毎ターン DOM を作り直して色遷移・フォーカスの持ち越しを防止。
  - **タブ離脱対策**: `visibilitychange` でタイマーを一時停止し、復帰時に一時停止モーダル表示。
  - **効果音（SE）・BGM（実装済み）**: Web Audio 合成で外部音源ゼロ（`src/lib/sound.ts` / `src/lib/bgm.ts`）。`title` / `battle` / `zone` / `boss` / `victory` / `defeat` を自動切替し、`visibilitychange` で裏タブ停止、`BGM: ON/OFF`・マスター `音: ON/OFF` に対応。
- **リザルト・復習データ（`localStorage`）**:
  - フェーズ1から間違えた／時間切れした問題を以下形式で蓄積する（フェーズ2の弱点攻略にそのまま利用）。
  ```ts
  interface WrongWordRecord {
    questionId: string;
    difficulty: Difficulty;
    wrongCount: number;
    timeoutCount: number;
    lastWrongAt: string; // ISO8601
  }
  ```
- **Cloudflare Workers 配信チェック**:
  - SPA リロード対策として `not_found_handling: "single-page-application"` を設定する。
  - `public/_headers` 等で `manifest.json` を `Cache-Control: no-cache` にし、`questions_*.json` は `?v=${datasetVersion}` 付きで取得する。
  - `data_pipeline/raw/`（`wnjpn.db`）は `.gitignore` に入れ、`public/` や Git に絶対に含めない。

### `manifest.json` 例

```json
{
  "schemaVersion": "1.0",
  "datasetVersion": "2026.12.1",
  "generatedAt": "2026-12-24T12:00:00Z",
  "licenseNotices": [
    "Japanese WordNet (wn-ja v1.1) - Copyright (c) 2009-2011 NICT / Bond et al."
  ],
  "difficulties": {
    "normal": {
      "label": "普通",
      "defaultTimeLimitMs": 10000,
      "file": "/questions/questions_normal.json",
      "stages": [
        {
          "stageId": "normal_s1",
          "order": 1,
          "title": "日常の基本語彙",
          "description": "普段の会話や文章で使う基本語を攻略",
          "questionCount": 10,
          "allowedTypes": ["meaning", "relation"],
          "bossEnemyId": "slime_king"
        }
      ]
    },
    "hard": {
      "label": "難しい",
      "defaultTimeLimitMs": 12000,
      "file": "/questions/questions_hard.json",
      "stages": [
        {
          "stageId": "hard_s1",
          "order": 1,
          "title": "評論文・硬質語彙",
          "description": "普段あまり使わない硬質な表現に挑戦",
          "questionCount": 10,
          "allowedTypes": ["meaning", "relation"],
          "bossEnemyId": "golem_sage"
        }
      ]
    }
  }
}
```

### 問題データ例（修正版）

```json
{
  "schemaVersion": "1.0",
  "datasetVersion": "2026.12.1",
  "difficulty": "hard",
  "questions": [
    {
      "id": "h_rel_0001",
      "type": "relation",
      "relationType": "synonym",
      "difficulty": "hard",
      "stageId": "hard_s1",
      "role": "boss",
      "pos": "n",
      "targetWord": "齟齬",
      "reading": "そご",
      "prompt": "「齟齬」と意味が最も近い語はどれ？",
      "choices": [
        { "id": "a", "text": "食い違い", "reading": "くいちがい" },
        { "id": "b", "text": "譲歩", "reading": "じょうほ" },
        { "id": "c", "text": "妥協", "reading": "だきょう" },
        { "id": "d", "text": "称賛", "reading": "しょうさん" }
      ],
      "answerId": "a",
      "explanation": "意見や物事がかみ合わず、食い違っていること。",
      "timeLimitMs": 12000,
      "tags": ["評論文", "類義語"],
      "source": { "kind": "wordnet", "synsetId": "07184149-n", "rewrittenBy": "llm" }
    }
  ]
}
```

### `src/types/question.ts`

```ts
export type Difficulty = "normal" | "hard";
export type PartOfSpeech = "n" | "v" | "a" | "r";
export type QuestionType = "meaning" | "fill_blank" | "relation";
export type RelationType = "synonym" | "antonym";

export interface Choice {
  id: string;
  text: string;
  reading?: string;
}

export interface QuestionSource {
  kind: "wordnet" | "manual" | "community";
  synsetId?: string | null;
  rewrittenBy?: "rule" | "llm" | "human";
}

interface BaseQuestion {
  id: string;
  difficulty: Difficulty;
  stageId: string;
  role: "normal" | "boss";
  pos: PartOfSpeech;
  targetWord: string;
  reading?: string;
  prompt: string;
  choices: [Choice, Choice, Choice, Choice];
  answerId: string;
  explanation: string;
  timeLimitMs?: number;
  tags?: string[];
  source?: QuestionSource;
}

export interface MeaningQuestion extends BaseQuestion {
  type: "meaning";
}

export interface FillBlankQuestion extends BaseQuestion {
  type: "fill_blank"; // prompt に "{{blank}}" を1つ含む
}

export interface RelationQuestion extends BaseQuestion {
  type: "relation";
  relationType: RelationType;
}

export type Question = MeaningQuestion | FillBlankQuestion | RelationQuestion;

export interface QuestionFile {
  schemaVersion: "1.0";
  datasetVersion: string;
  difficulty: Difficulty;
  questions: Question[];
}

export interface StageMeta {
  stageId: string;
  order: number;
  title: string;
  description: string;
  questionCount: number;
  allowedTypes: QuestionType[];
  bossEnemyId: string;
}

export interface DifficultyMeta {
  label: string;
  defaultTimeLimitMs: number;
  file: string;
  stages: StageMeta[];
}

export interface Manifest {
  schemaVersion: "1.0";
  datasetVersion: string;
  generatedAt: string;
  licenseNotices: string[];
  difficulties: Record<Difficulty, DifficultyMeta>;
}
```

---

## 5. データ作成パイプライン（`data_pipeline/`）

```text
data_pipeline/
├── raw/
│   ├── wnjpn.db                # 日本語 WordNet SQLite（.gitignore）
│   └── difficulty_dict.csv     # 任意: 難易度参照リスト (lemma, level)
├── config/
│   └── stages.json             # ステージ定義のマスター（manifest.json 生成元）
├── work/
│   ├── 01_candidates.jsonl     # WordNet抽出結果
│   ├── 02_scored.jsonl         # 難易度分類・絞り込み済み候補
│   ├── 03_drafts_cache.jsonl   # LLM整形結果のハッシュキャッシュ（再課金防止）
│   ├── 03_drafts.jsonl         # 採番・ID固定済みの4択下書き
│   └── 04_review.csv           # 人手レビュー用（status / reviewer_note 付き）
├── src/
│   ├── schema.py               # Pydantic v2（Question / Manifest 厳密検証）
│   ├── 01_extract_wordnet.py
│   ├── 02_score_difficulty.py
│   ├── 03_generate_drafts.py
│   └── 04_build_static_json.py
└── pyproject.toml
```

### 初回レビューで反映した必須修正点

1. **`01_extract_wordnet.py` のペア抽出バグ修正**
   - `unique_pairs[0]` から **`prompt_word, syn_word = unique_pairs[0]`** と組で取り出す（`lemmas[0]` 固定だと表記重複や別ペア混入が起きる）。
   - `wn-ja` の `lemmas` 順は頻度順ではないため、LLM へは **`lemmas[:10]` を渡して自然な語ペアを選ばせる**。
2. **二重正解トラップの回避**
   - `collect_distractors` から **`sim`（類似概念）を除外**する（`sim` はほぼ同義語になりやすく、誤答選択肢に混ぜると二重正解になる）。
   - 誤答候補は **同品詞の兄弟概念（co-hyponym）を優先**し、出題語・正解語と `synset` を共有する語は絶対除外。
   - 初回に `wnjpn.db` の `synset_def` / `synset_ex` 列名、`synlink` の `link` 種別、`hype` の向き（`synset1 -> synset2`）をクエリ確認する。
   - `VALID_LEMMA_RE` の `{2,8}` はノイズ対策として維持。1文字語が必要な分は `manual` で補うか将来緩和する。
3. **不変 ID の採番タイミング**
   - `03_generate_drafts.py` で採番・固定（例: `n_mean_0001` / `n_rel_0001` / `h_rel_0001` / `n_fill_0001`）。
   - `04_build_static_json.py` は行番号フォールバックを廃止し、**`id` 空欄はエラー**にする。
4. **`04_review.csv` の列拡張**
   - `status`: `draft | approved | rejected | needs_fix`
   - `reviewer_note`: 修正・却下理由のメモ
   - `choices` は `choice_1`〜`choice_4`、`answer_idx` は `1〜4` で管理。
5. **`04_build_static_json.py` の `manifest.json` 出力と整合性検証**
   - `config/stages.json` から `manifest.json` を自動生成する。
   - 以下を機械検証し、違反時はビルド中断する。
     - 全問題の `id` 非空・一意性
     - `difficulty` と出力先・`stageId` 所属の一致
     - `stageId` が `manifest.json` に存在すること
     - `type` が該当ステージの `allowedTypes` に含まれること
     - `fill_blank` の `{{blank}}` がちょうど1つ、かつ `answer_text` と `targetWord` の両方が `prompt` に露出していないこと
     - 選択肢テキストの重複なし（4つすべて別文字列）
   - ステージあたり10問未満は警告。`boss` は **`== 0` のとき警告**（15〜20問プールしてボスも複数候補から抽選できる設計を許容）。
6. **対義語（`antonym`）の補完方針**
   - `wnjpn.db` には対義語リンクが少ない前提で、WordNet自動抽出は「類義語・意味当て・穴埋め素材」を担当し、対義語は手元リストまたは少数バッチのLLM生成で補う。

---

## 6. AI 使用量（コスト・トークン）を抑える方針

### A. データ生成パイプライン側
1. **ルール処理で削り切ってからLLMへ渡す**
   - WordNet 57,238 synset をそのまま投げない。`02_score_difficulty.py` で「多義語除外・定義文あり・文字種OK・必要ステージ数×1.5〜2倍」まで絞る（例：フェーズ1は各難易度 60〜100問の候補だけ抽出）。
2. **形式ごとにLLM利用有無を分ける**
   - **C（類義語）**: まずはルール生成（0円）＋人手チェックで十分か確認。定義解説だけ必要なら短文バッチ生成。
   - **A（意味当て）**: WordNet の定義文は硬いのでLLMリライトが有効だが、**必要な語数分だけ**実行。
   - **B（穴埋め）**: フェーズ2まで生成しない。
3. **バッチ化 & 軽量モデル & 構造化出力**
   - 1件1リクエストではなく **10〜20語/リクエスト** にまとめ、システムプロンプトの重複課金を削減。
   - 短文整形タスクは安価な軽量モデルをデフォルトにし、バリデーション落ちや曖昧な語だけ再試行・上位モデルに回す。
4. **キャッシュで二度払い防止**
   - 入力ハッシュをキーに `work/03_drafts_cache.jsonl` へ保存。プロンプト調整や再実行時は未処理分だけ API を呼ぶ。
   - 開発・テスト時は `--limit 10` / `--dry-run` オプションを必須にする。
5. **CSVレビューで小さく回す**
   - 最初から500問作らず、まず **1ステージ（10〜15問）→ 動作確認 → 3ステージ（30〜45問）** の順で増やす。

### B. AIコーディング運用側
1. **`project.md` を単一情報源（SSOT）にする**
   - 次回チャットからはPDF全文を貼らず、`project.md` だけ参照させる。
2. **設計・データ・UIの会話を分離する**
   - 1タスク完了ごとに新しいスレッドに切り、長大なコンテキストの再送信を防ぐ。
3. **コード生成範囲を絞る**
   - 「まず `01_extract_wordnet.py` だけ」「次に `04_build_static_json.py` だけ」と1ファイル単位・動作確認単位で進める。

---

## 7. 運用ルール・次のステップ

### Git / コミット運用
- リポジトリ: `https://github.com/momijyu/goi-battle`（Public、`main` 直運用、PR / Issue 不使用）。
- コミットメッセージは **日本語**（例: `feat(battle): ...` / `fix(ui): ...`）。
- 機能追加・構成追加のまとまりはコミット可。UI変更や細かい見た目の調整はコミットせず、確認をもらってからまとめて区切る。

### 進捗チェックリスト
- [x] 基本仕様・UI/演出方針を確定（10体討伐・倒すまで進まない方式・ボス2問HP・カットイン・濃色立体ボタン・カスタムSVGロゴ・評価印ハンコ）
- [x] React + Vite + TypeScript ＋ Cloudflare Workers (Static Assets) デプロイ（`https://goi-battle.momijyu.dev/`）＆ GitHub 公開
- [x] `data_pipeline/` 作成・WordNet (`wnjpn.db`) 連携・本番問題 **444問（12ステージ：意味・類義・対義6＋文脈穴埋め6）**
- [x] 意味/穴埋めタブ分離・直近出題回避・PCホーム視覚中央調整
- [x] Web Audio 効果音（SE）＆画面/勝利/敗北別 BGM・タブ離脱自動停止・モバイル表示修正
- [x] 間違えた語彙一覧モーダル・OGP画像・ファビコン・iOSアイコン・リザルト共有ボタン（`Xで共有` / `結果をコピー`）
- [x] 間違えた語彙だけの再戦（復習モード：一覧モーダルから最大10語、正解で自動卒業）
- [ ] スマホ実機での最終チェック（BGM・穴埋め・共有・ホーム画面追加）
- [ ] 必要に応じた拡張（敵ドット絵差し替え・ランキング・非同期/リアルタイム対戦）
