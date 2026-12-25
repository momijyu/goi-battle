interface BlockGlyph {
  rows: string[];
  width: number;
}

const GLYPHS: Record<string, BlockGlyph> = {
  G: {
    width: 5,
    rows: [
      ".####",
      "#....",
      "#..##",
      "#...#",
      "#...#",
      ".####",
    ],
  },
  O: {
    width: 5,
    rows: [
      ".###.",
      "#...#",
      "#...#",
      "#...#",
      "#...#",
      ".###.",
    ],
  },
  I: {
    width: 3,
    rows: [
      "###",
      ".#.",
      ".#.",
      ".#.",
      ".#.",
      "###",
    ],
  },
  B: {
    width: 5,
    rows: [
      "####.",
      "#...#",
      "####.",
      "#...#",
      "#...#",
      "####.",
    ],
  },
  A: {
    width: 5,
    rows: [
      ".###.",
      "#...#",
      "#####",
      "#...#",
      "#...#",
      "#...#",
    ],
  },
  T: {
    width: 5,
    rows: [
      "#####",
      "..#..",
      "..#..",
      "..#..",
      "..#..",
      "..#..",
    ],
  },
  L: {
    width: 5,
    rows: [
      "#....",
      "#....",
      "#....",
      "#....",
      "#....",
      "#####",
    ],
  },
  E: {
    width: 5,
    rows: [
      "#####",
      "#....",
      "####.",
      "#....",
      "#....",
      "#####",
    ],
  },
};

const CELL = 10;
const GAP_CELLS = 1;

function layoutWord(word: string, startX: number, startY: number) {
  const blocks: { x: number; y: number; row: number }[] = [];
  let cursorX = startX;
  for (const ch of word) {
    const glyph = GLYPHS[ch];
    if (!glyph) continue;
    glyph.rows.forEach((rowStr, r) => {
      for (let c = 0; c < rowStr.length; c++) {
        if (rowStr[c] === "#") {
          blocks.push({ x: cursorX + c * CELL, y: startY + r * CELL, row: r });
        }
      }
    });
    cursorX += (glyph.width + GAP_CELLS) * CELL;
  }
  return { blocks, totalWidth: cursorX - startX - GAP_CELLS * CELL };
}

interface WordLayerProps {
  blocks: { x: number; y: number; row: number }[];
  topFill: string;
  bottomFill: string;
  extrudeFill: string;
  outlineFill: string;
}

function WordLayer({ blocks, topFill, bottomFill, extrudeFill, outlineFill }: WordLayerProps) {
  return (
    <g>
      {/* 外枠（太いインク縁取り） */}
      {blocks.map((b, i) => (
        <rect
          key={`o-${i}`}
          x={b.x - 3}
          y={b.y - 3}
          width={CELL + 6}
          height={CELL + 14}
          fill={outlineFill}
        />
      ))}
      {/* 下方向への立体押し出し */}
      {blocks.map((b, i) => (
        <rect
          key={`e-${i}`}
          x={b.x}
          y={b.y + 7}
          width={CELL + 0.4}
          height={CELL + 0.4}
          fill={extrudeFill}
        />
      ))}
      {/* 本体（上半分を明るくした2トーン） */}
      {blocks.map((b, i) => (
        <rect
          key={`f-${i}`}
          x={b.x}
          y={b.y}
          width={CELL + 0.4}
          height={CELL + 0.4}
          fill={b.row < 3 ? topFill : bottomFill}
        />
      ))}
      {/* 最上段の鋭いハイライト */}
      {blocks
        .filter((b) => b.row === 0)
        .map((b, i) => (
          <rect key={`h-${i}`} x={b.x} y={b.y} width={CELL + 0.4} height={2.5} fill="#ffffff" opacity={0.85} />
        ))}
    </g>
  );
}

/**
 * ドット絵の敵・水/赤の立体ボタンに合わせたカスタム SVG タイトルロゴ。
 */
export function GameLogo() {
  // 幅計算: GOI = 5+1+5+1+3 = 15 cells (150px), BATTLE = 5+1+5+1+5+1+5+1+5+1+5 = 35 cells (350px)
  const goi = layoutWord("GOI", 120, 26);
  const battle = layoutWord("BATTLE", 20, 102);

  return (
    <div className="flex flex-col items-center select-none mb-4 sm:mb-5">
      <svg
        viewBox="0 0 390 186"
        className="w-full max-w-[360px] sm:max-w-[420px] h-auto overflow-visible drop-shadow-[0_14px_24px_rgba(0,0,0,0.65)]"
        shapeRendering="crispEdges"
        role="img"
        aria-label="goi-battle"
      >
        <defs>
          <linearGradient id="logo-slash" x1="0%" y1="100%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#38bdf8" stopOpacity="0" />
            <stop offset="35%" stopColor="#7dd3fc" stopOpacity="0.95" />
            <stop offset="55%" stopColor="#ffffff" stopOpacity="1" />
            <stop offset="78%" stopColor="#fb7185" stopOpacity="0.95" />
            <stop offset="100%" stopColor="#fb7185" stopOpacity="0" />
          </linearGradient>
        </defs>

        {/* 背後のエンブレム板 */}
        <polygon
          points="36,48 354,32 370,152 22,166"
          fill="#0a1628"
          stroke="#1e3a5f"
          strokeWidth="3"
        />
        <polygon
          points="44,54 346,40 360,145 30,158"
          fill="none"
          stroke="#38bdf8"
          strokeWidth="1.5"
          opacity="0.35"
        />

        {/* 斜めに走る斬撃リボン */}
        <polygon points="8,162 384,22 390,34 16,174" fill="url(#logo-slash)" opacity="0.9" />
        <polygon points="2,172 376,36 378,40 4,176" fill="#e0f2fe" opacity="0.55" />

        {/* ロゴを少し前進感のある傾きで配置 */}
        <g transform="rotate(-2.5 195 93)">
          <WordLayer
            blocks={goi.blocks}
            topFill="#f0f9ff"
            bottomFill="#38bdf8"
            extrudeFill="#0369a1"
            outlineFill="#020617"
          />
          <WordLayer
            blocks={battle.blocks}
            topFill="#fff1f2"
            bottomFill="#fb7185"
            extrudeFill="#9f1239"
            outlineFill="#020617"
          />
        </g>

        {/* 斬撃の火花（ドット正方形） */}
        <rect x="336" y="18" width="9" height="9" fill="#fde047" />
        <rect x="354" y="34" width="6" height="6" fill="#ffffff" />
        <rect x="52" y="18" width="7" height="7" fill="#38bdf8" />
        <rect x="26" y="128" width="8" height="8" fill="#fb7185" />
      </svg>

      <div className="mt-1 px-3 py-1 border-2 border-[#38bdf8]/70 bg-[#0b223d] shadow-[0_3px_0_#0369a1] rounded-[2px]">
        <span className="text-xs font-black tracking-[0.26em] text-sky-100">
          4択語彙バトル
        </span>
      </div>
    </div>
  );
}
