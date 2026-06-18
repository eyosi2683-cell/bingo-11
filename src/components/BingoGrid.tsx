import { BingoCard } from "../types";
import { Star } from "lucide-react";

interface CellCoordinate {
  r: number;
  c: number;
}

interface BingoGridProps {
  card: BingoCard;
  drawnNumbers: number[];
  winningLine?: CellCoordinate[] | null;
  interactive?: boolean;
  onSelect?: () => void;
  isSelected?: boolean;
  isSmall?: boolean;
}

export default function BingoGrid({
  card,
  drawnNumbers,
  winningLine,
  interactive = false,
  onSelect,
  isSelected = false,
  isSmall = false
}: BingoGridProps) {
  const drawnSet = new Set(drawnNumbers);

  // Checks if a cell is part of the highlighted winning line coordinate list
  const isWinningCell = (r: number, c: number) => {
    if (!winningLine) return false;
    return winningLine.some(cell => cell.r === r && cell.c === c);
  };

  const headers = ["B", "I", "N", "G", "O"];

  return (
    <div
      onClick={interactive ? onSelect : undefined}
      className={`relative rounded-2xl overflow-hidden bg-navy-950/90 border transition-all duration-300 ${
        interactive ? "cursor-pointer hover:scale-[1.02]" : ""
      } ${
        isSelected
          ? "border-gold-500 casino-card-glow-active ring-2 ring-gold-500/50"
          : "border-navy-800 casino-card-glow hover:border-gold-700/50"
      } ${isSmall ? "p-2 md:p-3" : "p-2.5 sm:p-5 md:p-6"}`}
    >
      {/* Background patterns */}
      <div className="absolute inset-0 bg-radial-at-t from-navy-900/40 via-transparent to-transparent pointer-events-none" />

      {/* Outer Golden Corner Accents of Casino Style */}
      {!isSmall && (
        <div className="hidden sm:block">
          <div className="absolute top-2 left-2 w-3 h-3 border-t-2 border-l-2 border-gold-500/40 pointer-events-none" />
          <div className="absolute top-2 right-2 w-3 h-3 border-t-2 border-r-2 border-gold-500/40 pointer-events-none" />
          <div className="absolute bottom-2 left-2 w-3 h-3 border-b-2 border-l-2 border-gold-500/40 pointer-events-none" />
          <div className="absolute bottom-2 right-2 w-3 h-3 border-b-2 border-r-2 border-gold-500/40 pointer-events-none" />
        </div>
      )}

      {/* Grid structure */}
      <div className="flex flex-col gap-1 md:gap-2 relative z-10">
        {/* Column Headers: B I N G O */}
        <div className="grid grid-cols-5 gap-1 md:gap-2 text-center">
          {headers.map((letter, idx) => (
            <div
              key={idx}
              className={`font-sans font-extrabold tracking-wider text-transparent bg-clip-text bg-gradient-to-b from-gold-300 via-gold-500 to-gold-700 ${
                isSmall ? "text-[11px] md:text-base py-0.5" : "text-xs sm:text-xl md:text-2xl py-0.5 md:py-1"
              }`}
            >
              {letter}
            </div>
          ))}
        </div>

        {/* 5x5 Numbers Grid */}
        <div className={`grid grid-cols-5 ${isSmall ? "gap-0.5 md:gap-1" : "gap-1 sm:gap-1.5 md:gap-2"}`}>
          {card.numbers.map((rowArr, rowIndex) =>
            rowArr.map((cellValue, colIndex) => {
              const isFree = rowIndex === 2 && colIndex === 2;
              const isMarked = isFree || drawnSet.has(cellValue);
              const winning = isWinningCell(rowIndex, colIndex);

              return (
                <div
                  key={`${rowIndex}-${colIndex}`}
                  className={`relative flex items-center justify-center rounded-md md:rounded-lg aspect-square font-mono font-bold transition-all duration-300 ${
                    isSmall ? "text-[10px] md:text-xs" : "text-2xs sm:text-sm md:text-lg"
                  } ${
                    winning
                      ? "bg-gold-500 text-navy-950 font-extrabold shadow-lg shadow-gold-500/40 border border-gold-300 scale-102 z-20 animate-pulse"
                      : isMarked
                      ? "bg-gradient-to-br from-navy-900 to-navy-950 text-gold-400 border border-gold-500/30 casino-card-glow"
                      : "bg-navy-900/50 text-navy-200 border border-navy-800/60"
                  }`}
                >
                  {/* Decorative Gold Rings for Marked items */}
                  {isMarked && !winning && (
                    <div
                      className={`absolute inset-0.5 rounded-full border border-gold-500/65 flex items-center justify-center ${
                        isSmall ? "ring-1 ring-gold-500/5" : "ring-1 sm:ring-2 ring-gold-500/15"
                      }`}
                    />
                  )}

                  {/* Cell numbers */}
                  {isFree ? (
                    <div className="flex flex-col items-center justify-center">
                      <Star
                        size={isSmall ? 8 : 10}
                        fill="currentColor"
                        className={`${winning ? "text-navy-950" : "text-gold-400 animate-spin-slow"} sm:w-4 sm:h-4`}
                      />
                      {!isSmall && (
                        <span className={`text-[6px] md:text-[8px] tracking-tighter ${winning ? "text-navy-950 font-black" : "text-gold-300 font-bold"} scale-90 sm:scale-100`}>
                          FREE
                        </span>
                      )}
                    </div>
                  ) : (
                    <span className={winning ? "text-navy-950" : isMarked ? "text-gold-300 font-extrabold" : "text-navy-200"}>
                      {cellValue}
                    </span>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
