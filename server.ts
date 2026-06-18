import express from "express";
import { createServer } from "http";
import { Server, Socket } from "socket.io";
import path from "path";
import { createServer as createViteServer } from "vite";

// --- GAME DATA STRUCTURES & CONFIG ---

enum GamePhase {
  CARD_SELECTION = "CARD_SELECTION",
  LIVE_GAME = "LIVE_GAME",
  WINNER_ANNOUNCEMENT = "WINNER_ANNOUNCEMENT"
}

interface BingoCard {
  id: number; // 1 to 300
  numbers: number[][]; // 5x5 grid (numbers[2][2] = 0 is FREE SPACE)
}

interface Player {
  id: string; // Persistent client ID
  name: string;
  cards: BingoCard[];
  selectedCard: BingoCard | null;
  selectedCardId: number | null;
  isEligible: boolean; // Whether they qualify for Bingo
  isAutoAssigned: boolean;
  walletBalance: number;
}

interface GameState {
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
}

// --- CASINO NAMES DECORATIONS ---
const casinoAdjectives = ["Lucky", "Golden", "Royal", "High", "Jackpot", "Wild", "Spin", "Vegas", "Diamond", "Double", "Fortune", "Championship", "Empire", "Crown", "Midnight"];
const casinoNouns = ["Roller", "Shooter", "Spinner", "Ace", "Dealer", "Seeker", "Winner", "Croupier", "Player", "Star", "Slots", "Gambler", "Pro", "Wizard", "Millionaire"];

function generateCasinoName(): string {
  const adj = casinoAdjectives[Math.floor(Math.random() * casinoAdjectives.length)];
  const noun = casinoNouns[Math.floor(Math.random() * casinoNouns.length)];
  const num = Math.floor(Math.random() * 900) + 100;
  return `${adj} ${noun} #${num}`;
}

// Array shuffling utility
function shuffle<T>(array: T[]): T[] {
  const arr = [...array];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

// --- BINGO CARD GENERATOR ---
function generateCard(cardId: number): BingoCard {
  const columns: number[][] = [];
  
  // Column 1 (B): 1-15
  columns.push(shuffle(Array.from({ length: 15 }, (_, i) => i + 1)).slice(0, 5));
  // Column 2 (I): 16-30
  columns.push(shuffle(Array.from({ length: 15 }, (_, i) => i + 16)).slice(0, 5));
  // Column 3 (N): 31-45
  columns.push(shuffle(Array.from({ length: 15 }, (_, i) => i + 31)).slice(0, 5));
  // Column 4 (G): 46-60
  columns.push(shuffle(Array.from({ length: 15 }, (_, i) => i + 46)).slice(0, 5));
  // Column 5 (O): 61-75
  columns.push(shuffle(Array.from({ length: 15 }, (_, i) => i + 61)).slice(0, 5));

  const numbers: number[][] = [];
  for (let r = 0; r < 5; r++) {
    const row: number[] = [];
    for (let c = 0; c < 5; c++) {
      if (r === 2 && c === 2) {
        row.push(0); // Free space
      } else {
        row.push(columns[c][r]);
      }
    }
    numbers.push(row);
  }

  return { id: cardId, numbers };
}

// --- WIN VALIDATOR ---
function checkBingo(card: BingoCard, drawn: Set<number>): { hasBingo: boolean; winningLine: { r: number; c: number }[] | null } {
  const envCheck = (r: number, c: number) => {
    const val = card.numbers[r][c];
    return val === 0 || drawn.has(val);
  };

  // 1. Horizontal lines
  for (let r = 0; r < 5; r++) {
    const line: { r: number; c: number }[] = [];
    let wins = true;
    for (let c = 0; c < 5; c++) {
      if (envCheck(r, c)) {
        line.push({ r, c });
      } else {
        wins = false;
        break;
      }
    }
    if (wins) return { hasBingo: true, winningLine: line };
  }

  // 2. Vertical lines
  for (let c = 0; c < 5; c++) {
    const line: { r: number; c: number }[] = [];
    let wins = true;
    for (let r = 0; r < 5; r++) {
      if (envCheck(r, c)) {
        line.push({ r, c });
      } else {
        wins = false;
        break;
      }
    }
    if (wins) return { hasBingo: true, winningLine: line };
  }

  // 3. Diagonal 1 (top-left to bottom-right)
  {
    const line: { r: number; c: number }[] = [];
    let wins = true;
    for (let i = 0; i < 5; i++) {
      if (envCheck(i, i)) {
        line.push({ r: i, c: i });
      } else {
        wins = false;
        break;
      }
    }
    if (wins) return { hasBingo: true, winningLine: line };
  }

  // 4. Diagonal 2 (top-right to bottom-left)
  {
    const line: { r: number; c: number }[] = [];
    let wins = true;
    for (let i = 0; i < 5; i++) {
      if (envCheck(i, 4 - i)) {
        line.push({ r: i, c: 4 - i });
      } else {
        wins = false;
        break;
      }
    }
    if (wins) return { hasBingo: true, winningLine: line };
  }

  return { hasBingo: false, winningLine: null };
}

// --- PRE-GENERATE 300 UNIQUE BINGO CARDS ---
const globalPreGeneratedCards: BingoCard[] = Array.from({ length: 300 }, (_, i) => generateCard(i + 1));

// --- EXPRESS & SERVER INITIALIZATION ---
async function startServer() {
  const app = express();
  const httpServer = createServer(app);
  const io = new Server(httpServer, {
    cors: {
      origin: "*",
      methods: ["GET", "POST"]
    }
  });

  const PORT = 3000;

  // --- SERVER GAME STATE ---
  const players = new Map<string, Player>(); // playerId -> Player
  const socketToPlayer = new Map<string, string>(); // socketId -> playerId
  
  let gamePhase: GamePhase = GamePhase.CARD_SELECTION;
  let countdown = 30; // Seconds count
  let drawnNumbers: number[] = [];
  let currentBall: number | null = null;
  let winner: GameState["winner"] = null;
  let gameTimer: NodeJS.Timeout | null = null;

  // Helper to extract the list of players for safe broadcasting (no private details)
  function getPlayersSummary() {
    return Array.from(players.values()).map(p => ({
      id: p.id,
      name: p.name,
      hasSelected: !!p.selectedCard,
      selectedCardId: p.selectedCardId,
      isAutoAssigned: p.isAutoAssigned,
      isEligible: p.isEligible,
      walletBalance: p.walletBalance
    }));
  }

  function getSharedState(): GameState & { players: any[], liveCount: number } {
    return {
      phase: gamePhase,
      countdown,
      drawnNumbers,
      currentBall,
      winner,
      players: getPlayersSummary(),
      liveCount: io.sockets.sockets.size
    };
  }

  function broadcastGameState() {
    io.emit("game-state", getSharedState());
  }

  function broadcastCountdown() {
    io.emit("game-countdown", { countdown });
  }

  // Transitions: 
  function transitionToCardSelection() {
    console.log("Transitioning game state from: " + gamePhase + " to CARD_SELECTION");
    gamePhase = GamePhase.CARD_SELECTION;
    countdown = 30;
    drawnNumbers = [];
    currentBall = null;
    winner = null;

    // Refresh options for ALL players (clear previous selections)
    for (const player of players.values()) {
      player.cards = [];
      player.selectedCard = null;
      player.selectedCardId = null;
      player.isEligible = false;
      player.isAutoAssigned = false;
    }

    broadcastGameState();

    // Trigger individual updates so sockets get their fresh card options
    for (const [socketId, pId] of socketToPlayer.entries()) {
      const player = players.get(pId);
      if (player) {
        io.to(socketId).emit("profile-update", player);
      }
    }

    if (gameTimer) clearInterval(gameTimer);
    gameTimer = setInterval(() => {
      countdown--;
      if (countdown <= 0) {
        clearInterval(gameTimer!);
        gameTimer = null;
        transitionToLiveGame();
      } else {
        broadcastCountdown();
      }
    }, 1000);
  }

  function transitionToLiveGame() {
    console.log("Transitioning game state from: " + gamePhase + " to LIVE_GAME");
    gamePhase = GamePhase.LIVE_GAME;
    countdown = 0;
    drawnNumbers = [];
    currentBall = null;
    winner = null;

    // Auto-assign random card out of the 300 pre-generated ones for anyone who hasn't picked yet
    for (const player of players.values()) {
      // Automatic buy-in fee check: deduct $50. If they have less than $50, top-up to $1000 first!
      if (player.walletBalance < 50) {
        player.walletBalance = 1000;
      }
      player.walletBalance -= 50;

      if (!player.selectedCard) {
        const randIndex = Math.floor(Math.random() * 300);
        player.selectedCard = globalPreGeneratedCards[randIndex];
        player.selectedCardId = player.selectedCard.id;
        player.isAutoAssigned = true;
      }
      player.isEligible = false;
    }

    // Inform everyone
    broadcastGameState();

    // Update each individual player's state
    for (const [socketId, pId] of socketToPlayer.entries()) {
      const player = players.get(pId);
      if (player) {
        io.to(socketId).emit("profile-update", player);
      }
    }

    // Set drawing of numbers (RNG sequence)
    const remainingNumbers = shuffle(Array.from({ length: 75 }, (_, i) => i + 1));
    let drawCounter = 0;

    if (gameTimer) clearInterval(gameTimer);

    const drawBall = () => {
      if (gamePhase !== GamePhase.LIVE_GAME) return;

      if (remainingNumbers.length === 0 || drawCounter >= 75) {
        // All 75 balldrawn, no winner, reset automatically
        clearInterval(gameTimer!);
        gameTimer = null;
        transitionToCardSelection();
        return;
      }

      const nextBall = remainingNumbers.pop()!;
      drawnNumbers.push(nextBall);
      currentBall = nextBall;
      drawCounter++;

      // Verify everyone's eligibility for Bingo button
      const drawnSet = new Set(drawnNumbers);
      for (const player of players.values()) {
        if (player.selectedCard) {
          const { hasBingo } = checkBingo(player.selectedCard, drawnSet);
          player.isEligible = hasBingo;
        } else {
          player.isEligible = false;
        }
      }

      // Propagate draw event
      io.emit("ball-draw", {
        ball: nextBall,
        drawnNumbers,
        players: getPlayersSummary()
      });

      // Update individual player's profiles (gives them updated isEligible status)
      for (const [socketId, pId] of socketToPlayer.entries()) {
        const player = players.get(pId);
        if (player) {
          io.to(socketId).emit("profile-update", player);
        }
      }
    };

    // First ball is drawn after 4 seconds (as prompt says drawing one number every 4 seconds)
    gameTimer = setInterval(drawBall, 4000);
  }

  function transitionToWinner(winnerPlayerId: string, line: { r: number; c: number }[]) {
    console.log("Bingo claimed and verified! Transitioning to WINNER_ANNOUNCEMENT");
    if (gameTimer) clearInterval(gameTimer);
    gameTimer = null;

    const winningPlayer = players.get(winnerPlayerId);
    if (!winningPlayer || !winningPlayer.selectedCard) {
      // Emergency safety switch back to loop
      transitionToCardSelection();
      return;
    }

    gamePhase = GamePhase.WINNER_ANNOUNCEMENT;
    winningPlayer.walletBalance += 500; // Reward winner with $500 jackpot!

    winner = {
      id: winningPlayer.id,
      name: winningPlayer.name,
      card: winningPlayer.selectedCard,
      winningLine: line
    };
    countdown = 10; // 10-second countdown for next round starting

    broadcastGameState();

    gameTimer = setInterval(() => {
      countdown--;
      if (countdown <= 0) {
        clearInterval(gameTimer!);
        gameTimer = null;
        transitionToCardSelection();
      } else {
        broadcastCountdown();
      }
    }, 1000);
  }

  // --- ACTIVATE THE INITIAL STATE MACHINE IN-MEMORY ---
  transitionToCardSelection();

  // --- SOCKETS CHANNELS & CONNECTIONS ---
  io.on("connection", (socket: Socket) => {
    const handshakePlayerId = socket.handshake.query.playerId as string | undefined;
    let playerId = handshakePlayerId;

    if (!playerId || playerId === "undefined") {
      playerId = `p_${Math.random().toString(36).substr(2, 9)}`;
    }

    console.log(`Socket connected: ${socket.id}, Player ID: ${playerId}`);

    // Fetch or create profile
    let player = players.get(playerId);
    if (!player) {
      player = {
        id: playerId,
        name: generateCasinoName(),
        cards: [],
        selectedCard: null,
        selectedCardId: null,
        isEligible: false,
        isAutoAssigned: false,
        walletBalance: 1000 // Start with $1000 chips!
      };
      players.set(playerId, player);
    }

    // Link socket to playerId
    socketToPlayer.set(socket.id, playerId);

    // Initial emit for freshly connected client
    socket.emit("init", {
      profile: player,
      gameState: getSharedState(),
      globalCards: globalPreGeneratedCards
    });

    // Notify other players
    broadcastGameState();

    // Player action: Pick their specific card
    socket.on("select-card", ({ cardId }: { cardId: number }) => {
      const p = players.get(playerId);
      if (p) {
        const foundCard = globalPreGeneratedCards.find(c => c.id === cardId);
        if (foundCard) {
          p.selectedCard = foundCard;
          p.selectedCardId = cardId;
          p.isAutoAssigned = false;
          
          socket.emit("profile-update", p);
          broadcastGameState();
        }
      }
    });

    // Player action: Request free casino tokens top-up
    socket.on("top-up", () => {
      const p = players.get(playerId);
      if (p) {
        p.walletBalance += 1000;
        socket.emit("profile-update", p);
        broadcastGameState();
      }
    });

    // Player action: Change public nickname
    socket.on("change-name", ({ name }: { name: string }) => {
      const p = players.get(playerId);
      if (p && name && name.trim().length > 0) {
        p.name = name.trim().substring(0, 24);
        socket.emit("profile-update", p);
        broadcastGameState();
      }
    });

    // Player action: Press BINGO!
    socket.on("claim-bingo", () => {
      if (gamePhase !== GamePhase.LIVE_GAME) {
        socket.emit("bingo-reject", { reason: "Game is not in active play" });
        return;
      }
      const p = players.get(playerId);
      if (!p || !p.selectedCard) {
        socket.emit("bingo-reject", { reason: "You don't have a selection" });
        return;
      }

      // Authoritative verification!
      const currentDrawnSet = new Set(drawnNumbers);
      const { hasBingo, winningLine } = checkBingo(p.selectedCard, currentDrawnSet);

      if (hasBingo && winningLine) {
        // Declare them the winner!
        transitionToWinner(playerId, winningLine);
      } else {
        // False Bingo indicator
        socket.emit("bingo-reject", { reason: "Valid lines not found. Check again!" });
      }
    });

    // Start active game early
    socket.on("start-game", () => {
      if (gamePhase === GamePhase.CARD_SELECTION) {
        transitionToLiveGame();
      }
    });

    // Reset game / return to card selection lobby
    socket.on("reset-game", () => {
      transitionToCardSelection();
    });

    // Player leaving / socket disconnect
    socket.on("disconnect", () => {
      console.log(`Socket disconnected: ${socket.id}`);
      const associatedPlayerId = socketToPlayer.get(socket.id);
      socketToPlayer.delete(socket.id);

      // Clean up empty profiles after a 10s cooldown to survive tab refreshes safely
      if (associatedPlayerId) {
        setTimeout(() => {
          // Double check if playerId has any active socket
          let isStillOnline = false;
          for (const mappedId of socketToPlayer.values()) {
            if (mappedId === associatedPlayerId) {
              isStillOnline = true;
              break;
            }
          }
          if (!isStillOnline) {
            players.delete(associatedPlayerId);
            broadcastGameState();
          }
        }, 10000);
      }

      broadcastGameState();
    });
  });

  // --- VITE MIDDLEWARE / STATIC SERVES ---
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa"
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  // --- START EMBEDDED LISTENER ---
  httpServer.listen(PORT, "0.0.0.0", () => {
    console.log(`Casino Bingo Server running perfectly on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch(err => {
  console.error("Critical server bootstrap error:", err);
});
