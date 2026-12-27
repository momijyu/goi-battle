import { useEffect, useState } from "react";
import { loadQuestionsForDifficulty } from "../lib/questions";
import {
  clearMistakes,
  loadWrongWords,
  removeMistake,
  type WrongWordRecord,
} from "../lib/storage";
import type { Manifest, Question } from "../types/question";

interface ReviewModalProps {
  manifest: Manifest;
  onClose: () => void;
  onChangeCount: (nextCount: number) => void;
  onStartReview: (questions: Question[]) => void;
}

interface ReviewEntry {
  record: WrongWordRecord;
  question: Question | null;
}

const MAX_REVIEW_SESSION = 10;

export function ReviewModal({ manifest, onClose, onChangeCount, onStartReview }: ReviewModalProps) {
  const [entries, setEntries] = useState<ReviewEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [confirmClearAll, setConfirmClearAll] = useState(false);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  useEffect(() => {
    let cancelled = false;
    const records = Object.values(loadWrongWords()).sort((a, b) =>
      b.lastWrongAt.localeCompare(a.lastWrongAt),
    );
    if (records.length === 0) {
      setEntries([]);
      setLoading(false);
      return;
    }

    const neededDiffs = new Set(records.map((r) => r.difficulty));
    Promise.all(
      Array.from(neededDiffs).map((diff) => loadQuestionsForDifficulty(manifest, diff)),
    )
      .then((files) => {
        if (cancelled) return;
        const map = new Map<string, Question>();
        for (const f of files) {
          for (const q of f.questions) map.set(q.id, q);
        }
        setEntries(records.map((record) => ({ record, question: map.get(record.questionId) ?? null })));
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : "問題データの読み込みに失敗しました");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [manifest]);

  const handleRemove = (questionId: string) => {
    removeMistake(questionId);
    setEntries((prev) => {
      const next = prev.filter((e) => e.record.questionId !== questionId);
      onChangeCount(next.length);
      return next;
    });
  };

  const handleClearAll = () => {
    clearMistakes();
    setEntries([]);
    setConfirmClearAll(false);
    onChangeCount(0);
  };

  const validQuestions = entries
    .map((e) => ({ record: e.record, q: e.question }))
    .filter((item): item is { record: WrongWordRecord; q: Question } => item.q !== null)
    .sort((a, b) => {
      const countDiff =
        b.record.wrongCount + b.record.timeoutCount - (a.record.wrongCount + a.record.timeoutCount);
      if (countDiff !== 0) return countDiff;
      return b.record.lastWrongAt.localeCompare(a.record.lastWrongAt);
    })
    .map((item) => item.q);
  const battleCount = Math.min(validQuestions.length, MAX_REVIEW_SESSION);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="review-dialog-title"
        className="w-full max-w-lg max-h-[82dvh] flex flex-col border-2 border-slate-600 bg-slate-950 rounded-[3px] shadow-[0_6px_0_#020617] p-4 sm:p-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2 mb-3">
          <h2 id="review-dialog-title" className="text-base sm:text-lg font-black text-white">
            間違えた問題（{entries.length}問）
          </h2>
          {entries.length > 0 && !confirmClearAll && (
            <button
              type="button"
              onClick={() => setConfirmClearAll(true)}
              className="text-[11px] font-bold text-slate-400 hover:text-rose-300 cursor-pointer"
            >
              すべて消去
            </button>
          )}
          {confirmClearAll && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleClearAll}
                className="px-2 py-0.5 text-[11px] font-black bg-rose-600 text-white rounded-[2px] cursor-pointer"
              >
                消去する
              </button>
              <button
                type="button"
                onClick={() => setConfirmClearAll(false)}
                className="text-[11px] font-bold text-slate-400 cursor-pointer"
              >
                取消
              </button>
            </div>
          )}
        </div>

        <div className="flex-1 overflow-y-auto pr-1 space-y-2 mb-4">
          {loading && (
            <p className="text-xs text-slate-400 text-center py-8">読み込み中...</p>
          )}
          {error && (
            <div className="border border-rose-500 bg-rose-950/70 p-3 text-xs text-rose-200 rounded-[3px]">
              {error}
            </div>
          )}
          {!loading && !error && entries.length === 0 && (
            <p className="text-xs text-slate-400 text-center py-8">
              記録されている語彙はありません。
            </p>
          )}
          {!loading &&
            !error &&
            entries.map(({ record, question }) => {
              const answer = question?.choices.find((c) => c.id === question.answerId);
              return (
                <div
                  key={record.questionId}
                  className="border border-slate-700 bg-slate-900/85 p-3 rounded-[3px]"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
                        <span className="text-base font-black text-white">
                          {question?.targetWord ?? record.questionId}
                        </span>
                        {question?.reading && (
                          <span className="text-xs text-slate-400">（{question.reading}）</span>
                        )}
                      </div>
                      <div className="flex items-center gap-2 mt-0.5 text-[10px] font-bold">
                        {record.wrongCount > 0 && (
                          <span className="text-rose-400">誤答 {record.wrongCount}</span>
                        )}
                        {record.timeoutCount > 0 && (
                          <span className="text-amber-300">時間切れ {record.timeoutCount}</span>
                        )}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleRemove(record.questionId)}
                      className="shrink-0 px-2 py-1 text-[10px] font-black border border-slate-600 bg-slate-950 text-slate-300 hover:border-emerald-400 hover:text-emerald-200 rounded-[2px] cursor-pointer"
                    >
                      確認済
                    </button>
                  </div>
                  {question ? (
                    <>
                      <div className="text-xs font-bold text-emerald-300 mt-1.5">
                        正解：{answer?.text}
                      </div>
                      <p className="text-xs text-slate-300 mt-0.5 leading-relaxed">
                        {question.explanation}
                      </p>
                    </>
                  ) : (
                    <p className="text-xs text-slate-500 mt-1">
                      （この問題データは更新で削除されました）
                    </p>
                  )}
                </div>
              );
            })}
        </div>

        {!loading && !error && battleCount > 0 && (
          <div className="mb-2.5">
            <button
              type="button"
              onClick={() => onStartReview(validQuestions.slice(0, MAX_REVIEW_SESSION))}
              className="game-btn-primary w-full py-2.5 text-sm font-black cursor-pointer"
            >
              間違えた問題で再戦（{battleCount}問）
            </button>
            <p className="mt-1 text-center text-[10px] font-bold text-slate-400">
              正解して倒した問題は一覧から自動で外れます
            </p>
          </div>
        )}

        <button
          type="button"
          onClick={onClose}
          className="game-btn-ghost w-full py-2.5 text-sm font-black cursor-pointer"
        >
          閉じる
        </button>
      </div>
    </div>
  );
}
