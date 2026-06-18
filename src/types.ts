// --- SHARED GAME CONFIG & INTERFACES ---

export enum GamePhase {
  CARD_SELECTION = "CARD_SELECTION",
  LIVE_GAME = "LIVE_GAME",
  WINNER_ANNOUNCEMENT = "WINNER_ANNOUNCEMENT"
}

export interface BingoCard {
  id: number;
  numbers: number[][]; // 5x5 grid (numbers[2][2] = 0 is FREE SPACE)
}

export interface PlayerSummary {
  id: string;
  name: string;
  hasSelected: boolean;
  selectedCardId: number | null;
  isAutoAssigned: boolean;
  isEligible: boolean;
  walletBalance: number;
}

export interface PlayerProfile {
  id: string;
  name: string;
  cards: BingoCard[];
  selectedCard: BingoCard | null;
  selectedCardId: number | null;
  isEligible: boolean;
  isAutoAssigned: boolean;
  walletBalance: number;
}

export interface GameState {
  phase: GamePhase;
  countdown: number;
  drawnNumbers: number[];
  currentBall: number | null;
  winner: {
    id: string;
    name: string;
    card: BingoCard;
    winningLine: { r: number; c: number }[];
  } | null;
  players: PlayerSummary[];
  liveCount: number;
}
