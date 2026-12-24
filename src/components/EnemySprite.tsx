interface EnemySpriteProps {
  index: number;
  isBoss: boolean;
  bossEnemyId: string;
  animState: "idle" | "hit" | "lunge";
}

interface PixelPalette {
  body: string;
  shade: string;
  accent: string;
  eye: string;
  name: string;
}

const NORMAL_ENEMIES: { palette: PixelPalette; pattern: string[] }[] = [
  {
    palette: { body: "#38bdf8", shade: "#0284c7", accent: "#e0f2fe", eye: "#082f49", name: "ことばスライム" },
    pattern: [
      "......aa......",
      ".....abba.....",
      "....bbbbbb....",
      "...bbccccbb...",
      "..bbebbbebbb..",
      "..bbebbbebbb..",
      ".bbbbbccbbbbb.",
      ".bbddddddddbb.",
      ".bbddddddddbb.",
      "..dddddddddd..",
    ],
  },
  {
    palette: { body: "#a78bfa", shade: "#6d28d9", accent: "#ede9fe", eye: "#facc15", name: "もじコウモリ" },
    pattern: [
      "bb..........bb",
      "bbb..bbbb..bbb",
      ".bbbbaaaabbbb.",
      "..bbbebbebbb..",
      ".bbbbbccbbbbb.",
      "bb.bbddddbb.bb",
      "...d..dd..d...",
      "..............",
    ],
  },
  {
    palette: { body: "#34d399", shade: "#059669", accent: "#d1fae5", eye: "#064e3b", name: "ふせんゴーレム" },
    pattern: [
      "...bbbbbbbb...",
      "..baaaaaaaab..",
      "..bbebbbebbb..",
      "..bbbbbbbbbb..",
      ".bbddddddddbb.",
      "bb.ddccccdd.bb",
      "bb.dddddddd.bb",
      "...ddd..ddd...",
      "...ddd..ddd...",
      "...ddd..ddd...",
    ],
  },
  {
    palette: { body: "#fbbf24", shade: "#b45309", accent: "#fef3c7", eye: "#451a03", name: "じしょアイ" },
    pattern: [
      "....bbbbbb....",
      "..bbaaaaaabb..",
      ".bbccccccccbb.",
      ".bbccbbbbccbb.",
      ".bbcceeccbb...",
      ".bbccbbbbccbb.",
      "..bbddddddbb..",
      "....dddddd....",
    ],
  },
];

const BOSS_ENEMIES: Record<string, { palette: PixelPalette; pattern: string[] }> = {
  slime_king: {
    palette: { body: "#f43f5e", shade: "#9f1239", accent: "#fde047", eye: "#fff1f2", name: "スライムキング" },
    pattern: [
      "...a..aa..a...",
      "...a.aaaa.a...",
      "...aaaaaaaa...",
      "....bbbbbb....",
      "..bbaaaaaabb..",
      "..bbebbbebbb..",
      ".bbbebbbebbbb.",
      ".bbbbbccbbbbb.",
      "bbddddddddddbb",
      "bbddddddddddbb",
      ".dddddddddddd.",
      "..dddddddddd..",
    ],
  },
  golem_sage: {
    palette: { body: "#c084fc", shade: "#581c87", accent: "#38bdf8", eye: "#fef08a", name: "けんじゃゴーレム" },
    pattern: [
      "..aa.bbbb.aa..",
      "..aabaaaaaba..",
      "...bbebbebb...",
      "..bbbbccbbbb..",
      ".bbddddddddbb.",
      "bb.ddaaaadd.bb",
      "bb.ddaddadd.bb",
      "bb.dddddddd.bb",
      ".bbddd..dddbb.",
      "..dddd..dddd..",
      "..dddd..dddd..",
    ],
  },
};

function colorForChar(ch: string, palette: PixelPalette): string | null {
  switch (ch) {
    case "b":
      return palette.body;
    case "d":
      return palette.shade;
    case "a":
      return palette.accent;
    case "c":
      return palette.accent;
    case "e":
      return palette.eye;
    default:
      return null;
  }
}

/**
 * 将来 PNG / スプライトシートへ差し替え可能な敵表示コンポーネント。
 * 現段階は整数グリッド SVG でドット絵プレースホルダーを描画。
 */
export function EnemySprite({ index, isBoss, bossEnemyId, animState }: EnemySpriteProps) {
  const enemy = isBoss
    ? (BOSS_ENEMIES[bossEnemyId] ?? BOSS_ENEMIES.slime_king)
    : NORMAL_ENEMIES[index % NORMAL_ENEMIES.length];

  const rows = enemy.pattern.length;
  const cols = enemy.pattern[0].length;
  const sizeClass = isBoss ? "w-44 h-40 sm:w-52 sm:h-48" : "w-32 h-28 sm:w-40 sm:h-32";

  const animClass =
    animState === "hit"
      ? "animate-enemy-hit"
      : animState === "lunge"
        ? "animate-enemy-lunge"
        : "animate-enemy-idle";

  return (
    <div className="flex flex-col items-center gap-2 select-none">
      <div className="flex items-center gap-2">
        {isBoss && (
          <span className="px-2 py-0.5 text-[10px] font-black tracking-widest bg-rose-500 text-white uppercase rounded">
            BOSS
          </span>
        )}
        <span className="text-xs font-bold tracking-wider text-slate-200/90 drop-shadow">
          {enemy.palette.name}
        </span>
      </div>

      <div className={`relative flex items-center justify-center ${sizeClass}`}>
        <div
          className={`absolute bottom-1 h-3 rounded-full blur-sm ${
            isBoss ? "w-36 bg-rose-500/40" : "w-24 bg-sky-400/35"
          }`}
        />
        <svg
          viewBox={`0 0 ${cols} ${rows}`}
          className={`pixel-art w-full h-full drop-shadow-[0_10px_18px_rgba(0,0,0,0.55)] ${animClass}`}
          shapeRendering="crispEdges"
          role="img"
          aria-label={enemy.palette.name}
        >
          {enemy.pattern.map((row, y) =>
            row.split("").map((ch, x) => {
              const fill = colorForChar(ch, enemy.palette);
              if (!fill) return null;
              return <rect key={`${x}-${y}`} x={x} y={y} width={1} height={1} fill={fill} />;
            }),
          )}
        </svg>
      </div>
    </div>
  );
}
