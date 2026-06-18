import { useEffect, useState, useRef } from "react";
import { io, Socket } from "socket.io-client";
import { motion, AnimatePresence } from "motion/react";
import {
  Crown,
  Users,
  CheckCircle2,
  AlertCircle,
  Clock,
  Sparkles,
  Volume2,
  VolumeX,
  Edit2,
  Check,
  UserCheck,
  Award,
  CircleDot,
  MoreVertical,
  ArrowLeft,
  Trophy,
  User
} from "lucide-react";
import { GamePhase, BingoCard, PlayerProfile, GameState, PlayerSummary } from "./types";
import BingoGrid from "./components/BingoGrid";
import Confetti from "./components/Confetti";

// --- SOUND INTEGRATION ENGINE USING WEB AUDIO API ---
class CasinoAudioEngine {
  private ctx: AudioContext | null = null;
  public enabled: boolean = true;

  private initCtx() {
    if (!this.ctx) {
      this.ctx = new (window.AudioContext || (window as any).webkitAudioContext)();
    }
    if (this.ctx.state === "suspended") {
      this.ctx.resume();
    }
  }

  playTick() {
    if (!this.enabled) return;
    this.initCtx();
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    
    osc.type = "sine";
    osc.frequency.setValueAtTime(880, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(110, ctx.currentTime + 0.1);

    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.1);

    osc.connect(gain);
    gain.connect(ctx.destination);
    
    osc.start();
    osc.stop(ctx.currentTime + 0.1);
  }

  playDraw() {
    if (!this.enabled) return;
    this.initCtx();
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = "triangle";
    osc.frequency.setValueAtTime(330, ctx.currentTime);
    osc.frequency.setValueAtTime(440, ctx.currentTime + 0.1);

    osc2.type = "sine";
    osc2.frequency.setValueAtTime(660, ctx.currentTime);
    osc2.frequency.setValueAtTime(880, ctx.currentTime + 0.1);

    gain.gain.setValueAtTime(0.12, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.25);

    osc.connect(gain);
    osc2.connect(gain);
    gain.connect(ctx.destination);

    osc.start();
    osc2.start();
    osc.stop(ctx.currentTime + 0.25);
    osc2.stop(ctx.currentTime + 0.25);
  }

  playBingoEligible() {
    if (!this.enabled) return;
    this.initCtx();
    const ctx = this.ctx!;
    
    const playTone = (freq: number, start: number, duration: number) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, ctx.currentTime + start);
      gain.gain.setValueAtTime(0.15, ctx.currentTime + start);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + start + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(ctx.currentTime + start);
      osc.stop(ctx.currentTime + start + duration);
    };

    // Major golden casino arpeggio
    playTone(523.25, 0, 0.3); // C5
    playTone(659.25, 0.12, 0.3); // E5
    playTone(783.99, 0.24, 0.3); // G5
    playTone(1046.50, 0.36, 0.6); // C6
  }

  playWinner() {
    if (!this.enabled) return;
    this.initCtx();
    const ctx = this.ctx!;
    
    const playFlurry = (freqs: number[], startOffset: number) => {
      freqs.forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "sawtooth";
        osc.frequency.setValueAtTime(freq, ctx.currentTime + startOffset + (idx * 0.08));
        
        gain.gain.setValueAtTime(0.1, ctx.currentTime + startOffset + (idx * 0.08));
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + startOffset + (idx * 0.08) + 0.2);
        
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(ctx.currentTime + startOffset + (idx * 0.08));
        osc.stop(ctx.currentTime + startOffset + (idx * 0.08) + 0.2);
      });
    };

    playFlurry([523.25, 659.25, 783.99, 1046.5], 0);
    playFlurry([587.33, 739.99, 880.00, 1174.66], 0.4);
    playFlurry([659.25, 830.61, 987.77, 1318.51], 0.84);
  }
}

const audio = new CasinoAudioEngine();

export default function App() {
  const socketRef = useRef<Socket | null>(null);

  // --- COMPONENT STATES ---
  const [profile, setProfile] = useState<PlayerProfile | null>(null);
  const [globalCards, setGlobalCards] = useState<BingoCard[]>([]);
  const [gameState, setGameState] = useState<GameState>({
    phase: GamePhase.CARD_SELECTION,
    countdown: 30,
    drawnNumbers: [],
    currentBall: null,
    winner: null,
    players: [],
    liveCount: 1
  });

  const [connected, setConnected] = useState<boolean>(false);
  const [soundEnabled, setSoundEnabled] = useState<boolean>(true);
  const [nameEditing, setNameEditing] = useState<boolean>(false);
  const [editingNameValue, setEditingNameValue] = useState<string>("");
  const [bingoError, setBingoError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<"leaderboard" | "play" | "profile">("play");
  const [showAllTickets, setShowAllTickets] = useState<boolean>(false);
  const [showDrawTrayFull, setShowDrawTrayFull] = useState<boolean>(false);
  const [showManualSet, setShowManualSet] = useState<boolean>(false);
  const [manualCardIdInput, setManualCardIdInput] = useState<string>("");

  // Pagination & Search States for pre-generated cards on Screen 1
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [currentPage, setCurrentPage] = useState<number>(1);
  const cardsPerPage = 9; // Grid display split

  // Local storage playerId retrieval or generation
  useEffect(() => {
    let storedPlayerId = localStorage.getItem("bingo_playerId");
    if (!storedPlayerId) {
      storedPlayerId = `p_${Math.random().toString(36).substr(2, 9)}`;
      localStorage.setItem("bingo_playerId", storedPlayerId);
    }

    // Connect to WebSocket using same domain, supplying playerId in query params
    const socket = io({
      query: { playerId: storedPlayerId },
      transports: ["websocket", "polling"]
    });
    
    socketRef.current = socket;

    socket.on("connect", () => {
      setConnected(true);
    });

    socket.on("disconnect", () => {
      setConnected(false);
    });

    socket.on("init", ({ profile: p, gameState: g, globalCards: gc }: { profile: PlayerProfile, gameState: GameState, globalCards?: BingoCard[] }) => {
      setProfile(p);
      setGameState(g);
      setEditingNameValue(p.name);
      if (gc) {
        setGlobalCards(gc);
      }
    });

    socket.on("game-state", (g: GameState) => {
      // Play tick sounds on countdown update
      if (g.countdown !== gameState.countdown && g.countdown <= 5 && g.phase !== GamePhase.LIVE_GAME) {
        audio.playTick();
      }
      setGameState(g);
    });

    socket.on("game-countdown", ({ countdown }: { countdown: number }) => {
      if (countdown <= 5 && countdown > 0) {
        audio.playTick();
      }
      setGameState(prev => ({ ...prev, countdown }));
    });

    socket.on("ball-draw", ({ ball, drawnNumbers, players }: { ball: number, drawnNumbers: number[], players: PlayerSummary[] }) => {
      audio.playDraw();
      
      setGameState(prev => {
        // Trigger congratulations gong audio if player just became newly eligible
        const prevEligibility = profile?.isEligible;
        const matchingPlayer = players.find(p => p.id === profile?.id);
        if (matchingPlayer?.isEligible && !prevEligibility) {
          audio.playBingoEligible();
        }
        return {
          ...prev,
          currentBall: ball,
          drawnNumbers,
          players
        };
      });
    });

    socket.on("profile-update", (p: PlayerProfile) => {
      // Sound chime on state transition if bingo eligibility just triggered
      if (p.isEligible && !profile?.isEligible) {
        audio.playBingoEligible();
      }
      setProfile(p);
      setEditingNameValue(p.name);
    });

    socket.on("bingo-reject", ({ reason }: { reason: string }) => {
      setBingoError(reason);
      setTimeout(() => setBingoError(null), 4000);
    });

    return () => {
      socket.close();
    };
  }, []);

  // Sync state sound context state
  useEffect(() => {
    audio.enabled = soundEnabled;
  }, [soundEnabled]);

  // Audio queue on actual winner screen entering
  useEffect(() => {
    if (gameState.phase === GamePhase.WINNER_ANNOUNCEMENT) {
      audio.playWinner();
    }
  }, [gameState.phase]);

  // Action: Select Card
  const handleSelectCard = (cardId: number) => {
    audio.playTick();
    socketRef.current?.emit("select-card", { cardId });
  };

  // Action: Save custom username
  const handleSaveName = () => {
    if (editingNameValue.trim().length > 0) {
      socketRef.current?.emit("change-name", { name: editingNameValue.trim() });
      setNameEditing(false);
    }
  };

  // Action: Press BINGO!
  const handleClaimBingo = () => {
    if (profile?.isEligible) {
      socketRef.current?.emit("claim-bingo");
    }
  };

  // Check if ball number is drawn
  const isBallDrawn = (num: number) => {
    return gameState.drawnNumbers.includes(num);
  };

  // Calculate matching letter coordinates for history ball
  const getBallLabel = (num: number) => {
    if (num >= 1 && num <= 15) return `B-${num}`;
    if (num >= 16 && num <= 30) return `I-${num}`;
    if (num >= 31 && num <= 45) return `N-${num}`;
    if (num >= 46 && num <= 60) return `G-${num}`;
    if (num >= 61 && num <= 75) return `O-${num}`;
    return `${num}`;
  };

  // Assign column colors to balls
  const getBallPrefixColor = (num: number) => {
    if (num >= 1 && num <= 15) return "text-emerald-400 border-emerald-500/30"; // B
    if (num >= 16 && num <= 30) return "text-amber-400 border-amber-500/30"; // I
    if (num >= 31 && num <= 45) return "text-red-400 border-red-500/30"; // N
    if (num >= 46 && num <= 60) return "text-blue-400 border-blue-500/30"; // G
    return "text-purple-400 border-purple-500/30"; // O
  };

  // Filter 300 pre-generated cards based on search query
  const filteredCards = globalCards.filter(card => {
    if (!searchQuery.trim()) return true;
    return card.id.toString().includes(searchQuery.trim());
  });

  const totalPages = Math.ceil(filteredCards.length / cardsPerPage);
  const pageToRender = Math.min(currentPage, totalPages || 1);
  const startIndex = (pageToRender - 1) * cardsPerPage;
  const paginatedCards = filteredCards.slice(startIndex, startIndex + cardsPerPage);

  // Selected card to show in the 5x5 preview (defaults to 85 to match screenshots initially)
  const fallbackCard: BingoCard = {
    id: profile?.selectedCardId ?? 85,
    numbers: Array.from({ length: 5 }, () => Array(5).fill(0)),
  };
  const selectedCardToPreview = globalCards.find(c => c.id === (profile?.selectedCardId ?? 85)) || globalCards[0] || fallbackCard;

  return (
    <div className="min-h-screen bg-navy-950 text-white font-sans flex flex-col relative overflow-x-hidden selection:bg-gold-500 selection:text-navy-950">
      
      {/* Background radial gradient layers */}
      <div className="absolute inset-0 bg-[radial-gradient(circle_at_top,_var(--tw-gradient-stops))] from-navy-900/50 via-navy-950 to-navy-950 pointer-events-none" />
      <div className="absolute top-0 left-1/2 -translate-x-1/2 w-full max-w-7xl h-[450px] bg-gold-500/[0.02] rounded-full blur-[120px] pointer-events-none" />

      {/* --- TOP HEADER NAVIGATION PANEL --- */}
      <header className="border-b border-navy-900 bg-navy-950/80 backdrop-blur-md sticky top-0 z-30 px-4 py-3 md:py-4">
        <div className="max-w-7xl mx-auto flex items-center justify-between gap-4">
          
          {/* Logo Brand */}
          <div className="flex items-center gap-2">
            <span className="flex items-center justify-center w-8 h-8 rounded-lg bg-gradient-to-br from-gold-400 to-gold-600 text-navy-950 shadow-md">
              <Sparkles size={16} fill="currentColor" />
            </span>
            <div>
              <h1 className="text-base md:text-lg font-extrabold tracking-tight leading-none text-transparent bg-clip-text bg-gradient-to-r from-gold-300 via-gold-500 to-gold-600">
                ROYAL BINGO
              </h1>
              <p className="text-[10px] tracking-wide text-navy-400 uppercase font-bold">
                Online Casino Lobby
              </p>
            </div>
          </div>

          {/* Sound, Status & Nickname controls */}
          <div className="flex items-center gap-2 md:gap-4">
            
            {/* Nickname Editor */}
            {profile && (
              <div className="flex items-center gap-1.5 md:gap-2 bg-navy-900/60 px-3 py-1.5 rounded-xl border border-navy-800">
                {nameEditing ? (
                  <div className="flex items-center gap-1">
                    <input
                      type="text"
                      className="bg-navy-950 border border-gold-500/50 rounded px-2 py-0.5 text-xs text-gold-300 focus:outline-none focus:ring-1 focus:ring-gold-500 w-24 md:w-36 font-semibold"
                      value={editingNameValue}
                      onChange={(e) => setEditingNameValue(e.target.value)}
                      onKeyDown={(e) => e.key === "Enter" && handleSaveName()}
                      maxLength={18}
                      autoFocus
                    />
                    <button
                      onClick={handleSaveName}
                      className="p-1 text-emerald-400 hover:bg-navy-800 rounded transition"
                      title="Save"
                    >
                      <Check size={14} />
                    </button>
                  </div>
                ) : (
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold text-navy-200">
                      Seat: <span className="text-gold-300 font-extrabold">{profile.name}</span>
                    </span>
                    <button
                      onClick={() => setNameEditing(true)}
                      className="p-1 text-navy-400 hover:text-gold-400 transition"
                      title="Edit seat name"
                    >
                      <Edit2 size={12} />
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Sound Toggle */}
            <button
              onClick={() => setSoundEnabled(!soundEnabled)}
              className="p-2 bg-navy-900/60 border border-navy-800 rounded-xl text-navy-300 hover:text-gold-400 hover:border-gold-500/30 transition flex items-center justify-center"
              title={soundEnabled ? "Mute audio cues" : "Unmute audio cues"}
            >
              {soundEnabled ? <Volume2 size={16} /> : <VolumeX size={16} />}
            </button>

            {/* Force Reset Room */}
            <button
              onClick={() => {
                audio.playTick();
                socketRef.current?.emit("reset-game");
              }}
              className="px-3 py-2 bg-red-950/40 border border-red-500/30 hover:bg-red-900/40 hover:border-red-500 rounded-xl text-[10px] uppercase font-black text-red-500 transition"
              title="Reset current room state back to card selection lobby"
            >
              Reset Room
            </button>

            {/* Socket Status indicator */}
            <div className="flex items-center gap-1.5 bg-navy-900/60 px-2.5 py-1.5 rounded-xl border border-navy-800">
              <span className={`w-2 h-2 rounded-full ${connected ? "bg-emerald-500 shadow-sm shadow-emerald-500/30" : "bg-red-500 animate-pulse"}`} />
              <span className="text-[10px] uppercase tracking-wider font-extrabold text-navy-300 hidden sm:inline">
                {connected ? "Lobby Live" : "Offline"}
              </span>
            </div>

          </div>
        </div>
      </header>

      {/* --- ERROR MESSAGE OVERLAYS --- */}
      <AnimatePresence>
        {bingoError && (
          <motion.div
            initial={{ opacity: 0, y: -20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -20 }}
            className="fixed top-20 left-1/2 -translate-x-1/2 z-50 w-full max-w-sm px-4"
          >
            <div className="bg-red-950/90 border border-red-500 text-red-100 px-4 py-3 rounded-xl flex items-center gap-2 shadow-lg backdrop-blur">
              <AlertCircle size={20} className="text-red-400 shrink-0" />
              <p className="text-xs font-bold leading-snug">{bingoError}</p>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <main className="flex-1 w-full max-w-md md:max-w-7xl mx-auto px-2 md:px-4 py-3 md:py-6 flex flex-col gap-3 md:gap-6 relative z-10">

        {/* --- SCREEN 1: CARD SELECTION PHASE (CUSTOM WANA BINGO THEME) --- */}
        {activeTab === "play" && gameState.phase === GamePhase.CARD_SELECTION && (
          <div className="max-w-md mx-auto w-full bg-[#05141e] border border-[#0f2c3d] rounded-3xl overflow-hidden shadow-2xl flex flex-col">
            
            {/* Top Green Connected Bar */}
            <div className="bg-[#e2f9eb] py-2 text-center text-xs font-bold text-[#1a5f35] flex items-center justify-center gap-1.5 border-b border-[#cceadc] select-none">
              <span className="inline-block w-4 h-4 rounded-full bg-[#34c759] text-white flex items-center justify-center text-[10px] font-black">✓</span>
              <span>Connected</span>
            </div>

            {/* Custom Wana Bingo Title Area */}
            <div className="flex items-center justify-between px-4 py-3 bg-[#0a1e29] border-b border-[#0f2c3d]/60 select-none">
              <button onClick={() => audio.playTick()} className="text-white hover:text-gold-400 transition p-1">
                <ArrowLeft size={20} />
              </button>
              <span className="text-xl font-bold tracking-wide text-white uppercase font-sans">
                Wana bingo
              </span>
              <button onClick={() => audio.playTick()} className="text-white hover:text-gold-400 transition p-1">
                <MoreVertical size={20} />
              </button>
            </div>

            {/* Top Row of 5 Stats Bubbles */}
            <div className="grid grid-cols-5 gap-2 px-4 py-4 bg-[#05141e]">
              <button
                onClick={() => {
                  audio.playTick();
                  setActiveTab("play");
                }}
                className="aspect-square flex flex-col items-center justify-center rounded-full bg-[#0d2a3c] border border-cyan-500/30 text-cyan-400 active:scale-95 transition"
              >
                <span className="text-[9px] uppercase tracking-wider font-extrabold text-cyan-500">Back</span>
                <span className="text-base font-black mt-0.5">←</span>
              </button>

              <button
                onClick={() => {
                  audio.playTick();
                  setActiveTab("profile");
                }}
                className="aspect-square flex flex-col items-center justify-center rounded-full bg-[#0d2a3c] border border-cyan-500/30 text-cyan-400 active:scale-95 transition animate-pulse"
              >
                <span className="text-[9px] uppercase tracking-wider font-extrabold text-cyan-500 leading-none">Wallet</span>
                <span className="text-sm font-black mt-0.5 text-white font-mono leading-none">
                  {profile?.walletBalance ?? 1000}
                </span>
              </button>

              <div className="aspect-square flex flex-col items-center justify-center rounded-full bg-[#0d2a3c] border border-cyan-500/30 text-cyan-400">
                <span className="text-[9px] uppercase tracking-wider font-extrabold text-cyan-500 text-center leading-none">Active</span>
                <span className="text-sm font-black text-white leading-none mt-0.5">1</span>
              </div>

              <div className="aspect-square flex flex-col items-center justify-center rounded-full bg-[#0d2a3c] border border-cyan-500/30 text-cyan-400">
                <span className="text-[9px] uppercase tracking-wider font-extrabold text-cyan-500 leading-none">Stake</span>
                <span className="text-sm font-black font-mono text-white mt-0.5 leading-none">10</span>
              </div>

              <div className="aspect-square flex flex-col items-center justify-center rounded-full bg-[#0d2a3c] border border-cyan-500/30 text-cyan-400">
                <span className="text-[9px] uppercase tracking-wider font-extrabold text-cyan-500 leading-none">Bonus</span>
                <span className="text-sm font-black font-mono text-white mt-0.5 leading-none">50</span>
              </div>
            </div>

            {/* Jackpot Display Progress widget */}
            <div className="px-4 py-3.5 bg-[#061824] border-y border-[#102d40] flex flex-col gap-2">
              <div className="flex items-center justify-between text-xs tracking-wide border-0 p-0 m-0 bg-transparent">
                <div className="flex items-center gap-1.5 font-sans font-black text-[#10c5fc]">
                  <span>10 ETB JACKPOT</span>
                </div>
                <div className="font-mono font-black text-white text-xs">
                  65 <span className="text-gray-500">/ 500</span>
                </div>
                <div className="flex items-center gap-1 bg-red-950/20 border border-red-500/30 px-1.5 py-0.5 rounded text-[9px] font-black text-red-500">
                  <span className="w-1.5 h-1.5 rounded-full bg-red-500 animate-pulse" />
                  <span>LIVE</span>
                </div>
              </div>
              <div className="w-full bg-[#030d14] h-1.5 rounded-full overflow-hidden">
                <div className="bg-[#10c5fc] h-full rounded-full transition-all duration-1000" style={{ width: "13%" }} />
              </div>
            </div>

            {/* Extremely compact, professional Ticket Switcher Interface */}
            <div className="p-4 bg-[#05141e] flex flex-col gap-2 border-b border-[#0f2c3d]/30">
              
              <div className="flex items-center justify-between text-[11px] text-[#9bc6dd]/80 uppercase font-black tracking-wider px-1">
                <span className="flex items-center gap-1">
                  🎟️ SELECT BINGO CARD:
                </span>
                <span className="text-gold-400 font-bold flex items-center gap-1">
                  ⏳ Starts in: <span className="font-mono text-white text-xs">{gameState.countdown}s</span>
                </span>
              </div>

              {/* Precise slider and arrow steppers */}
              <div className="flex items-center gap-3 bg-[#030d14] p-3 rounded-2xl border border-[#0d2a3c]">
                
                {/* Stepper Decrement */}
                <button
                  onClick={() => {
                    audio.playTick();
                    const activeId = profile?.selectedCardId ?? 85;
                    const prevId = activeId > 1 ? activeId - 1 : 300;
                    handleSelectCard(prevId);
                  }}
                  className="w-10 h-10 select-none rounded-xl bg-[#0d2a3c] hover:bg-[#163f57] border border-[#102d40] text-cyan-400 font-mono font-black text-lg active:scale-95 transition-all text-center flex items-center justify-center outline-none cursor-pointer"
                >
                  -
                </button>

                {/* Center Numeric Slider */}
                <div className="flex-1 flex flex-col">
                  <div className="flex items-baseline justify-between mb-1">
                    <span className="text-[10px] uppercase font-black text-gray-400">Slide to select</span>
                    <span className="text-xs bg-[#0d2a3c] font-mono font-black text-[#10c5fc] px-2 py-0.5 rounded border border-[#163f57] flex items-center gap-1.5 shadow-sm">
                      <span className="text-[9px] uppercase text-gray-500 font-bold font-sans">ID</span> #{selectedCardToPreview.id}
                    </span>
                  </div>
                  <input
                    type="range"
                    min="1"
                    max="300"
                    value={selectedCardToPreview.id}
                    onChange={(e) => {
                      handleSelectCard(Number(e.target.value));
                    }}
                    className="w-full h-1.5 bg-[#081b27] rounded-lg appearance-none cursor-pointer accent-[#10c5fc] outline-none"
                  />
                </div>

                {/* Stepper Increment */}
                <button
                  onClick={() => {
                    audio.playTick();
                    const activeId = profile?.selectedCardId ?? 85;
                    const nextId = activeId < 300 ? activeId + 1 : 1;
                    handleSelectCard(nextId);
                  }}
                  className="w-10 h-10 select-none rounded-xl bg-[#0d2a3c] hover:bg-[#163f57] border border-[#102d40] text-cyan-400 font-mono font-black text-lg active:scale-95 transition-all text-center flex items-center justify-center outline-none cursor-pointer"
                >
                  +
                </button>
              </div>

              {/* Horizontal surrounding tickets selector */}
              <div className="flex items-center gap-1.5 py-1 select-none">
                <span className="text-[9px] font-black text-[#567a92] uppercase shrink-0 leading-none">Nearby:</span>
                <div className="flex-1 flex items-center gap-1.5 overflow-x-auto scrollbar-none pb-0.5 snap-x">
                  {[-3, -2, -1, 0, 1, 2, 3].map((diff) => {
                    let sibId = selectedCardToPreview.id + diff;
                    if (sibId < 1) sibId += 300;
                    if (sibId > 300) sibId -= 300;
                    
                    const isSelectedGridCard = selectedCardToPreview.id === sibId;
                    return (
                      <button
                        key={sibId}
                        onClick={() => handleSelectCard(sibId)}
                        className={`text-2xs font-mono font-black py-1.5 px-3 rounded-lg snap-center transition-all shrink-0 border cursor-pointer ${
                          isSelectedGridCard
                            ? "bg-[#34c759] text-white border-emerald-300 shadow shadow-[#34c759]/20"
                            : "bg-[#0d2a3c]/40 text-[#9bc6dd]/80 border-[#102d40]"
                        }`}
                      >
                        #{sibId}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Dropdown Grid toggler */}
              <div className="flex items-center justify-center pt-0.5 select-none">
                <button
                  onClick={() => {
                    audio.playTick();
                    setShowAllTickets(!showAllTickets);
                  }}
                  className="text-[10px] font-black uppercase text-cyan-500 hover:text-cyan-400 flex items-center gap-1 transition cursor-pointer"
                >
                  {showAllTickets ? "▲ Collapse Full Grid" : "▼ Open Full Grid list (1 - 300)"}
                </button>
              </div>

              {/* Collapsible Full Grid representation */}
              {showAllTickets && (
                <div className="mt-2 bg-[#030d14] rounded-2xl border border-[#0d2a3c] p-2">
                  <div className="grid grid-cols-10 gap-1 overflow-y-auto max-h-[140px] scrollbar-thin scrollbar-thumb-cyan-500/20 pr-0.5">
                    {Array.from({ length: 300 }, (_, index) => {
                      const cardId = index + 1;
                      const isCurrent = selectedCardToPreview.id === cardId;
                      return (
                        <button
                          key={cardId}
                          onClick={() => {
                            handleSelectCard(cardId);
                          }}
                          className={`aspect-square rounded-full flex items-center justify-center font-bold font-mono text-[9px] transition-all border cursor-pointer ${
                            isCurrent
                              ? "bg-[#34c759] text-white border-white/20 shadow-sm"
                              : "bg-[#0d2a3c]/50 text-[#9bc6dd]/70 border-[#102d40] text-3xs"
                          }`}
                        >
                          {cardId}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

            </div>

            {/* Selected ticket 5x5 card numbers representation (Consistent & beautiful!) */}
            {selectedCardToPreview && (
              <div className="flex flex-col items-center justify-center bg-[#05141e] p-4 border-t border-[#0f2c3d]/60">
                <div className="max-w-[250px] w-full">
                  <BingoGrid
                    card={selectedCardToPreview}
                    drawnNumbers={[]}
                    isSmall={true}
                  />
                </div>
              </div>
            )}

            {/* Under card control buttons */}
            <div className="grid grid-cols-2 gap-4 px-4 py-4 bg-[#05141e] border-t border-[#0f2c3d]/60">
              <button
                onClick={() => {
                  audio.playTick();
                  const randCardId = Math.floor(Math.random() * 300) + 1;
                  handleSelectCard(randCardId);
                }}
                className="bg-[#0f677d] hover:bg-[#137d99] active:scale-95 text-white font-sans font-black text-xs py-3 rounded-full uppercase tracking-wider transition-all shadow-md"
              >
                Refresh
              </button>
              <button
                onClick={() => {
                  audio.playBingoEligible();
                  socketRef.current?.emit("start-game");
                }}
                className="bg-[#e44d18] hover:bg-[#fa551b] active:scale-95 text-white font-sans font-black text-xs py-3 rounded-full uppercase tracking-wider transition-all shadow-md shadow-[#e44d18]/15"
              >
                Start Game
              </button>
            </div>

            {/* Active Players presence monitor inside card tray */}
            <div className="px-4 py-2 border-t border-[#0f2c3d]/20 bg-[#030d14]/40 text-left">
              <span className="text-[9px] font-black uppercase text-gray-400 tracking-wider">
                LOBBY PLAYERS:
              </span>
              <div className="flex flex-wrap gap-1.5 mt-1 pb-2">
                {gameState.players.slice(0, 10).map(p => (
                  <span
                    key={p.id}
                    className={`text-[8px] font-extrabold uppercase px-2 py-0.5 rounded-full border ${
                      p.id === profile?.id
                        ? "bg-gold-950/20 border-gold-500/40 text-gold-400"
                        : "bg-[#0d2a3c]/30 border-[#102d40] text-[#9cbcd0]"
                    }`}
                  >
                    ● {p.name}
                  </span>
                ))}
              </div>
            </div>

          </div>
        )}

        {/* --- LEADERBOARD TAB VIEW --- */}
        {activeTab === "leaderboard" && (
          <div className="max-w-md mx-auto w-full bg-[#05141e] border border-[#0f2c3d] rounded-3xl overflow-hidden shadow-2xl p-6 text-center">
            <div className="inline-flex p-3 rounded-full bg-gold-500/10 text-gold-400 mb-2">
              <Trophy size={36} className="animate-bounce" />
            </div>
            <h2 className="text-xl font-black text-white uppercase tracking-wider">
              Bingo Standings
            </h2>
            <p className="text-xs text-[#9bc6dd] mt-1 uppercase font-bold tracking-wide">
              Hall of Casino Champions
            </p>

            <div className="mt-6 flex flex-col gap-2.5">
              {[
                { name: "Royal King 👑", score: "$18,450", wins: 34 },
                { name: "Slam Slinger 🎰", score: "$12,100", wins: 22 },
                { name: "Jackpot Joe 💸", score: "$9,500", wins: 18 },
                { name: "Gold Digger 💰", score: "$7,050", wins: 13 },
                { name: "Wana Master ✨", score: "$5,000", wins: 10 }
              ].map((ch, i) => (
                <div
                  key={i}
                  className="flex items-center justify-between px-4 py-3 bg-[#0d2a3c] rounded-xl border border-[#163f57]/20"
                >
                  <div className="flex items-center gap-2.5">
                    <span className="font-mono text-xs font-bold text-cyan-400">#{i + 1}</span>
                    <span className="text-xs font-black text-white">{ch.name}</span>
                  </div>
                  <div className="flex items-center gap-4 text-xs">
                    <span className="font-bold text-emerald-400">{ch.score}</span>
                    <span className="text-[10px] uppercase tracking-wide bg-[#102d45] px-2 py-0.5 rounded font-black text-gold-400">
                      {ch.wins} wins
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* --- USER PROFILE TAB VIEW --- */}
        {activeTab === "profile" && (
          <div className="max-w-md mx-auto w-full bg-[#05141e] border border-[#0f2c3d] rounded-3xl overflow-hidden shadow-2xl p-6">
            <h2 className="text-xl font-black text-white uppercase tracking-wider text-center flex items-center justify-center gap-1.5">
              <User size={20} className="text-gold-500" />
              Your Casino Card
            </h2>
            <p className="text-xs text-center text-[#9bc6dd] uppercase font-bold tracking-wider mt-1">
              Active Member Details
            </p>

            {/* Profile Info Details card */}
            <div className="bg-[#020c13] rounded-2xl p-4 border border-[#0d2a3c] mt-6 flex flex-col gap-4">
              <div className="flex flex-col gap-1.5">
                <span className="text-[10px] text-cyan-500 font-extrabold uppercase">
                  Edit Casino Nickname
                </span>
                <div className="flex items-center gap-2.5">
                  <input
                    type="text"
                    className="bg-[#0d2a3c] border border-[#163f57] rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:ring-1 focus:ring-gold-500 w-full font-bold"
                    value={editingNameValue}
                    onChange={(e) => setEditingNameValue(e.target.value)}
                    maxLength={18}
                  />
                  <button
                    onClick={() => {
                      audio.playBingoEligible();
                      handleSaveName();
                    }}
                    className="bg-[#34c759] hover:bg-[#2fb350] p-2 rounded-xl text-white font-bold transition shadow-md"
                    title="Save Name"
                  >
                    <Check size={18} />
                  </button>
                </div>
              </div>

              <div className="border-t border-[#0d2a3c] pt-4 flex flex-col gap-1">
                <span className="text-[10px] text-cyan-500 font-extrabold uppercase">
                  Casino Chips Balance
                </span>
                <div className="text-2xl font-black text-gold-400 font-mono flex items-baseline gap-1 mt-1">
                  <span>$</span>
                  <span>{(profile?.walletBalance ?? 1000).toLocaleString()}</span>
                  <span className="text-[10px] text-gray-500 ml-1.5 uppercase font-bold">chips</span>
                </div>
              </div>

              <button
                onClick={() => {
                  audio.playBingoEligible();
                  socketRef.current?.emit("top-up");
                }}
                className="w-full bg-gradient-to-r from-gold-500 to-gold-600 hover:from-gold-400 hover:to-gold-500 py-3 rounded-full text-xs font-black uppercase text-black tracking-widest transition-all shadow-md mt-2 flex items-center justify-center gap-1.5"
              >
                <Sparkles size={14} fill="currentColor" />
                Drip Feed $1,000 Free Chips
              </button>
            </div>
          </div>
        )}

        {/* --- SCREEN 2: ACTIVE LIVE GAME PHASE --- */}
        {activeTab === "play" && gameState.phase === GamePhase.LIVE_GAME && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            
            {/* LEFT COLUMN: ACTIVE USER INTERACTIVE BINGO PANEL (7 COLS) */}
            <div className="lg:col-span-8 flex flex-col gap-6">
              
              {/* Main Active Draw Sphere HUD (Highly Optimized & responsive!) */}
              <div className="bg-gradient-to-br from-navy-900 to-navy-950 border border-[#0d2a3c] rounded-2xl md:rounded-3xl p-3 md:p-6 relative overflow-hidden casino-card-glow flex flex-row items-center gap-3 md:gap-6">
                
                {/* Visual Glass Cage with drawn ball */}
                <div className="relative shrink-0 flex items-center justify-center w-14 h-14 md:w-36 md:h-36 rounded-full bg-navy-950 border border-navy-850 shadow-inner overflow-hidden">
                  <div className="absolute inset-0 bg-radial-at-t from-gold-500/10 via-transparent to-transparent pointer-events-none" />
                  
                  {/* Floating Glowing Aura */}
                  <AnimatePresence mode="wait">
                    {gameState.currentBall ? (
                      <motion.div
                        key={gameState.currentBall}
                        initial={{ scale: 0.3, rotate: -45, y: 15, opacity: 0 }}
                        animate={{ scale: 1, rotate: 0, y: 0, opacity: 1 }}
                        exit={{ scale: 1.4, rotate: 45, y: -15, opacity: 0 }}
                        transition={{ type: "spring", damping: 12, stiffness: 100 }}
                        className="relative z-10 w-11 h-11 md:w-28 md:h-28 rounded-full bg-gradient-to-br from-gold-200 via-gold-400 to-gold-600 shadow-xl shadow-gold-500/35 p-0.5 md:p-1 select-none cursor-default"
                      >
                        <div className="w-full h-full rounded-full bg-navy-950 flex flex-col items-center justify-center border border-gold-100/60 md:border-2 relative">
                          <div className="absolute top-0.5 text-[6px] md:text-[11px] font-black tracking-widest text-gold-500 leading-none scale-90 md:scale-100">
                            BINGO
                          </div>
                          
                          <span className="text-sm md:text-3xl font-black font-mono tracking-tight text-white leading-none mt-1 md:mt-2">
                            {gameState.currentBall}
                          </span>
                          
                          <span className="text-[5px] md:text-[10px] uppercase font-bold tracking-widest text-gold-400 leading-none mt-0.5 md:mt-1 hidden xs:block">
                            {getBallLabel(gameState.currentBall).split("-")[0]}
                          </span>
                        </div>
                      </motion.div>
                    ) : (
                      <div className="text-center p-1 md:p-3">
                        <CircleDot size={20} className="text-gold-500/40 animate-pulse mx-auto md:mb-1" />
                        <span className="text-[6px] md:text-[9px] tracking-wider uppercase font-black text-navy-400 block leading-none">
                          Spinning
                        </span>
                      </div>
                    )}
                  </AnimatePresence>
 
                  {/* Wire Grid Backdrop lines */}
                  <div className="absolute inset-0 border border-gold-500/5 rounded-full pointer-events-none scale-90" />
                  <div className="absolute inset-0 border border-gold-500/5 rounded-full pointer-events-none scale-75" />
                </div>
 
                {/* Drawn ball HUD context info */}
                <div className="flex-1 flex flex-col gap-1 md:gap-2.5 text-left">
                  <div>
                    <span className="text-[8px] md:text-[9px] font-black tracking-widest uppercase text-gold-400 px-1.5 py-0.5 bg-gold-400/10 rounded border border-gold-400/20 inline-block">
                      Live Casino Roller
                    </span>
                    <h3 className="text-xs md:text-xl font-black text-white leading-none mt-1">
                      {gameState.currentBall ? `Drawn: Ball #${getBallLabel(gameState.currentBall)}` : "Awaiting Draw Cage..."}
                    </h3>
                    <p className="text-[10px] md:text-xs text-navy-400 mt-1 hidden md:block">
                      New lucky balls draw every 4 seconds. Cell highlights and markings update automatically. Keep an eye on your card and slam the button when a real line hits!
                    </p>
                  </div>
 
                  {/* Horizontal small trail of previous drawn balls */}
                  {gameState.drawnNumbers.length > 0 && (
                    <div className="flex flex-col gap-0.5 md:gap-1 text-left">
                      <span className="text-[8px] md:text-[9px] uppercase tracking-widest font-black text-navy-400">
                        History (Latest first):
                      </span>
                      <div className="flex items-center gap-1 overflow-x-auto pb-0.5 scrollbar-none">
                        {gameState.drawnNumbers.slice(-6).reverse().map((num, i) => (
                          <div
                            key={`${num}-${i}`}
                            className={`flex items-center justify-center shrink-0 w-6 h-6 md:w-8 md:h-8 rounded-full bg-navy-950 font-mono text-[9px] md:text-xs font-black border ${getBallPrefixColor(num)}`}
                            title={getBallLabel(num)}
                          >
                            {num}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* Player selected Bingo Grid & claim CTA wrapper */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-stretch">
                
                {/* Active Card */}
                {profile?.selectedCard ? (
                  <div className="flex flex-col gap-2">
                    <div className="flex flex-col gap-1.5 p-1 bg-navy-950/40 rounded-xl border border-navy-900/50 mb-1">
                      <div className="flex items-center justify-between px-1.5 py-1">
                        <div className="flex items-center gap-1.5">
                          <span className="text-xs font-bold text-navy-300">
                            Card Assigned: <span className="text-gold-400 font-extrabold font-mono">Option #{profile.selectedCardId}</span>
                          </span>
                          {profile.isAutoAssigned && (
                            <span className="bg-amber-500/10 border border-amber-500/30 text-amber-400 text-[8px] uppercase font-black tracking-wider px-1.5 py-0.5 rounded shadow-sm">
                              Auto-Seat
                            </span>
                          )}
                        </div>
                        
                        {/* MANUAL SET OPTION BUTTON */}
                        <button
                          onClick={() => {
                            audio.playTick();
                            setShowManualSet(!showManualSet);
                            setManualCardIdInput(profile.selectedCardId?.toString() || "92");
                          }}
                          className="bg-navy-900 hover:bg-[#0d2a3c] text-[10px] text-cyan-400 font-black uppercase tracking-wider px-2 py-1 rounded-lg border border-[#0d2a3c] transition active:scale-95 cursor-pointer flex items-center gap-1"
                        >
                          ⚙️ {showManualSet ? "Close" : "Manual Set Option"}
                        </button>
                      </div>

                      {/* Expanded compact form to set Card Option manually */}
                      {showManualSet && (
                        <div className="mx-1 mb-1 p-2 bg-[#030d14] rounded-xl border border-[#0d2a3c] flex flex-col gap-1.5 select-none text-left">
                          <div className="flex items-center justify-between">
                            <span className="text-[10px] font-black uppercase text-gray-400">
                              Enter Ticket ID (1 - 300):
                            </span>
                            <span className="text-[9px] text-navy-400">
                              Choose your lucky number!
                            </span>
                          </div>
                          
                          <div className="flex items-center gap-2">
                            {/* Numeric input limit 1-300 */}
                            <input
                              type="number"
                              min="1"
                              max="300"
                              value={manualCardIdInput}
                              onChange={(e) => {
                                const val = e.target.value;
                                setManualCardIdInput(val);
                              }}
                              placeholder="e.g. 92"
                              className="w-16 bg-navy-950 text-white font-mono font-black text-center text-xs px-2 py-1.5 rounded-lg border border-[#163f57] outline-none focus:border-cyan-500 transition"
                            />

                            {/* Range slider picker */}
                            <input
                              type="range"
                              min="1"
                              max="300"
                              value={Number(manualCardIdInput) || 1}
                              onChange={(e) => {
                                setManualCardIdInput(e.target.value);
                              }}
                              className="flex-1 h-1.5 bg-[#081b27] rounded-lg appearance-none cursor-pointer accent-cyan-500 outline-none"
                            />

                            {/* Apply Button */}
                            <button
                              onClick={() => {
                                const num = parseInt(manualCardIdInput, 10);
                                if (!isNaN(num) && num >= 1 && num <= 300) {
                                  audio.playTick();
                                  handleSelectCard(num);
                                  setShowManualSet(false);
                                } else {
                                  setBingoError("Ticket ID must be between 1 and 300.");
                                  setTimeout(() => setBingoError(null), 3000);
                                }
                              }}
                              className="bg-[#34c759] hover:bg-[#2db04e] active:scale-95 text-white text-[10px] font-black uppercase tracking-wider px-3 py-1.5 rounded-lg shadow-sm border border-emerald-300 transition cursor-pointer"
                            >
                              Apply
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                    
                    <BingoGrid
                      card={profile.selectedCard}
                      drawnNumbers={gameState.drawnNumbers}
                    />
                  </div>
                ) : (
                  <div className="text-center py-20 bg-navy-900/30 border border-navy-900 rounded-3xl flex flex-col justify-center">
                    <CircleDot size={32} className="text-gold-500/20 animate-pulse mx-auto mb-2" />
                    <p className="text-xs text-navy-300 font-bold">Registering assigned ticket...</p>
                  </div>
                )}

                {/* LARGE STICKY PROMPT BUTTON */}
                <div className="flex flex-col justify-between bg-navy-900/40 border border-navy-850 rounded-3xl p-6 casino-card-glow relative overflow-hidden">
                  <div className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-gold-600 via-gold-400 to-gold-600" />
                  
                  <div className="flex flex-col gap-2 relative z-10">
                    <h3 className="text-sm font-black text-white uppercase tracking-wider flex items-center gap-2">
                      <Crown size={16} className="text-gold-400" />
                      Slam the Bingo Button!
                    </h3>
                    <p className="text-xs text-navy-300">
                      The server monitors all layouts 24/7. Your BINGO trigger validates only when the grid forms a genuine horizontal line, vertical line, or complete diagonal cross.
                    </p>
                  </div>

                  {/* Dynamic Help guidelines */}
                  <div className="my-4 bg-navy-950/70 p-3 rounded-xl border border-navy-850/60 flex flex-col gap-1">
                    <span className="text-[10px] uppercase font-black text-navy-400 tracking-wider">
                      Seat Eligibility Status:
                    </span>
                    {profile?.isEligible ? (
                      <span className="text-xs font-extrabold text-emerald-400 flex items-center gap-1 animate-pulse">
                        <CheckCircle2 size={12} /> BINGO DISCOVERED! PRESS NOW!
                      </span>
                    ) : (
                      <span className="text-xs font-bold text-amber-500/90 flex items-center gap-1">
                        <CircleDot size={12} className="animate-spin-slow text-amber-500" /> Scanning grid numbers...
                      </span>
                    )}
                  </div>

                  {/* GIANT CASINO SHIELDS BINGO BUTTON */}
                  <button
                    onClick={handleClaimBingo}
                    disabled={!profile?.isEligible}
                    className={`relative w-full py-5 rounded-2xl font-black uppercase text-lg tracking-wider transition-all duration-300 shadow-xl overflow-hidden cursor-pointer ${
                      profile?.isEligible
                        ? "bg-gradient-to-b from-gold-300 via-gold-500 to-gold-600 text-navy-950 shadow-gold-500/35 border-t border-gold-200 active:scale-95 hover:brightness-110"
                        : "bg-navy-900 text-navy-500 border border-navy-800 cursor-not-allowed shadow-none"
                    }`}
                  >
                    {profile?.isEligible && (
                      <div className="absolute inset-0 bg-[radial-gradient(circle_at_center,_var(--tw-gradient-stops))] from-white/30 via-transparent to-transparent opacity-60 animate-pulse pointer-events-none" />
                    )}
                    CLAIM BINGO!
                  </button>
                </div>

              </div>
            </div>

            {/* RIGHT COLUMN: ACTIVE DRAW TABLE + SCOREBOARD (4 COLS) */}
            <div className="lg:col-span-4 flex flex-col gap-6">
              
              {/* Grand Bingo masterboard layout (75 values) */}
              <div className="bg-navy-900/40 border border-navy-900 rounded-3xl p-4 md:p-5 casino-card-glow text-left">
                <div className="flex items-center justify-between mb-2 md:mb-4 pb-2 border-b border-navy-800">
                  <h3 className="text-xs font-black uppercase tracking-widest text-navy-200 flex items-center gap-1.5">
                    <CircleDot size={14} className="text-gold-500" />
                    Casino Draw Tray
                  </h3>
                  <span className="text-[10px] font-bold text-navy-400">
                    {gameState.drawnNumbers.length}/75 drawn
                  </span>
                </div>

                {/* Collapsible Toggle for mobile */}
                <div className="flex lg:hidden items-center justify-center mb-3">
                  <button
                    onClick={() => {
                      audio.playTick();
                      setShowDrawTrayFull(!showDrawTrayFull);
                    }}
                    className="text-[10px] font-black uppercase text-[#10c5fc] hover:text-[#10c5fc]/80 flex items-center gap-1 cursor-pointer bg-navy-950/60 px-3 py-1.5 rounded-full border border-[#0d2a3c]"
                  >
                    {showDrawTrayFull ? "▲ Hide Board Layout" : "▼ Show Full Board Layout (1 - 75)"}
                  </button>
                </div>

                {/* Grid layout wrapper */}
                <div className={`${showDrawTrayFull ? "flex" : "hidden lg:flex"} flex-col gap-2`}>
                  {[
                    { label: "B", range: { min: 1, max: 15 }, color: "text-emerald-400" },
                    { label: "I", range: { min: 16, max: 30 }, color: "text-amber-400" },
                    { label: "N", range: { min: 31, max: 45 }, color: "text-red-400" },
                    { label: "G", range: { min: 46, max: 60 }, color: "text-blue-400" },
                    { label: "O", range: { min: 61, max: 75 }, color: "text-purple-400" },
                  ].map((col) => {
                    // Populate columns array
                    const cellNums = Array.from(
                      { length: col.range.max - col.range.min + 1 },
                      (_, idx) => col.range.min + idx
                    );

                    return (
                      <div key={col.label} className="flex gap-2 items-center">
                        {/* Letter indicator */}
                        <span className={`w-4 font-extrabold text-xs text-center ${col.color}`}>
                          {col.label}
                        </span>
                        
                        {/* Numbers grid list */}
                        <div className="flex-1 grid grid-cols-5 xs:grid-cols-8 sm:grid-cols-15 md:grid-cols-15 lg:grid-cols-5 gap-1">
                          {cellNums.map((num) => {
                            const drawn = isBallDrawn(num);
                            return (
                              <div
                                key={num}
                                className={`text-[10px] font-mono font-bold aspect-square flex items-center justify-center rounded transition-all duration-300 ${
                                  drawn
                                    ? "bg-gold-500/25 border border-gold-500/40 text-gold-300 font-extrabold casino-card-glow-active"
                                    : "bg-navy-950/60 text-navy-600 border border-navy-950/30 text-[9px]"
                                }`}
                                title={`Ball ${col.label}-${num}`}
                              >
                                {num}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* High contrast, compact mobile Summary banner (Visible only when full-board is closed on mobile) */}
                {!showDrawTrayFull && (
                  <div className="block lg:hidden mt-1 p-2.5 bg-navy-950/70 rounded-2xl border border-navy-850/60 text-left">
                    <span className="text-[9px] uppercase tracking-wider font-extrabold text-navy-400 block mb-1">
                      Latest Drawn Numbers:
                    </span>
                    {gameState.drawnNumbers.length > 0 ? (
                      <div className="flex flex-wrap gap-1">
                        {gameState.drawnNumbers.slice(-10).reverse().map((num) => (
                          <span
                            key={num}
                            className="bg-gold-500/20 text-gold-300 border border-gold-500/30 font-mono font-bold text-[10px] px-2 py-0.5 rounded-md"
                          >
                            {getBallLabel(num)}
                          </span>
                        ))}
                      </div>
                    ) : (
                      <span className="text-[10px] text-navy-500 font-medium">No numbers drawn yet.</span>
                    )}
                  </div>
                )}
              </div>

              {/* Lobby Standings and presence monitor */}
              <div className="bg-navy-900/20 border border-navy-900 rounded-3xl p-5">
                <h3 className="text-xs font-black uppercase tracking-widest text-navy-200 mb-4 pb-2 border-b border-navy-800 flex items-center gap-1.5">
                  <Users size={14} />
                  Lobby Presence ({gameState.players.length})
                </h3>
                
                <div className="flex flex-col gap-2.5 max-h-56 overflow-y-auto scrollbar-none pr-1">
                  {gameState.players.map(p => (
                    <div
                      key={p.id}
                      className={`flex items-center justify-between px-3 py-2 rounded-xl border text-xs ${
                        p.id === profile?.id
                          ? "bg-gold-950/20 border-gold-500/30 text-gold-300 font-extrabold"
                          : "bg-navy-900/40 border-navy-850 text-navy-200"
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        <span className="w-1.5 h-1.5 rounded-full bg-navy-400" />
                        <span className="truncate max-w-[120px]">{p.name} {p.id === profile?.id && "(You)"}</span>
                      </div>
                      
                      {/* Live state status tags */}
                      {p.isEligible ? (
                        <span className="text-[10px] uppercase font-black text-emerald-400 animate-pulse flex items-center gap-1">
                          <CheckCircle2 size={10} /> Eligible
                        </span>
                      ) : (
                        <span className="text-[10px] text-navy-500 font-bold uppercase">
                          Playing
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              </div>

            </div>

          </div>
        )}

        {/* --- SCREEN 3: WINNER ANNOUNCEMENT SCREEN --- */}
        {activeTab === "play" && gameState.phase === GamePhase.WINNER_ANNOUNCEMENT && gameState.winner && (
          <div className="flex flex-col items-center justify-center py-6 relative z-10 max-w-2xl mx-auto w-full text-center">
            
            {/* Confetti raining cascade */}
            <Confetti />

            {/* Victory Badge */}
            <motion.div
              initial={{ scale: 0.5, y: 50, opacity: 0 }}
              animate={{ scale: 1, y: 0, opacity: 1 }}
              transition={{ type: "spring", damping: 12, stiffness: 80 }}
              className="flex flex-col items-center gap-3"
            >
              <div className="relative inline-flex items-center justify-center p-4 rounded-full bg-gradient-to-tr from-gold-500 to-gold-400 text-navy-950 shadow-2xl shadow-gold-500/40 scale-110 mb-2">
                <Award size={48} className="animate-spin-slow" />
                <div className="absolute inset-0 border border-gold-300 rounded-full scale-110 animate-ping opacity-30" />
              </div>

              <h2 className="text-4xl md:text-5xl font-black tracking-tight text-transparent bg-clip-text bg-gradient-to-r from-gold-200 via-gold-400 to-gold-600 uppercase">
                BINGO WINNER!
              </h2>

              {/* Winner seat details */}
              <div className="bg-navy-900/60 border border-navy-800 rounded-2xl px-6 py-3.5 shadow-lg max-w-md w-full mt-2">
                <span className="text-[9px] uppercase tracking-widest text-gold-400 font-black">
                  Crowned Champion
                </span>
                <p className="text-xl md:text-2xl font-black text-white mt-1">
                  {gameState.winner.name}
                </p>
                {gameState.winner.id === profile?.id && (
                  <p className="text-xs font-black text-emerald-400 mt-1 uppercase flex items-center justify-center gap-1">
                    <CheckCircle2 size={12} /> That's you! Jackpot claimed!
                  </p>
                )}
              </div>
            </motion.div>

            {/* Showing the detailed winning card & highlighting the victory line */}
            <motion.div
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.4, duration: 0.5 }}
              className="mt-8 w-full max-w-sm flex flex-col gap-2"
            >
              <span className="text-xs font-bold text-navy-300 uppercase tracking-widest text-left px-1 flex items-center gap-1.5 justify-center">
                <Crown size={14} className="text-gold-500" />
                Winning Card & Verified Mark Table
              </span>
              <BingoGrid
                card={gameState.winner.card}
                drawnNumbers={gameState.drawnNumbers}
                winningLine={gameState.winner.winningLine}
              />
            </motion.div>

            {/* Countdown reset indicator */}
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ delay: 0.8 }}
              className="mt-8 flex flex-col items-center gap-1.5"
            >
              <div className="flex items-center gap-2 text-navy-400 font-medium">
                <Clock size={16} className="animate-pulse text-gold-500" />
                <span>Next match begins in <span className="font-extrabold text-white font-mono text-base">{gameState.countdown}s</span>...</span>
              </div>
              <p className="text-[10px] text-navy-500 font-bold uppercase tracking-wider">
                Looping automatically 24/7/365
              </p>
            </motion.div>

          </div>
        )}

      </main>

      {/* --- STICKY FOOTER BOTTOM NAVIGATION BAR --- */}
      <div className="sticky bottom-0 left-0 right-0 z-40 bg-[#07131b] border-t border-[#0f2c3d]/60 shadow-2xl px-6 py-2 select-none shrink-0">
        <div className="max-w-md mx-auto flex items-center justify-between">
          
          {/* Leaderboard Tab */}
          <button
            onClick={() => {
              audio.playTick();
              setActiveTab("leaderboard");
            }}
            className={`flex flex-col items-center justify-center py-1 bg-transparent border-0 outline-none ${
              activeTab === "leaderboard" ? "text-gold-400 font-extrabold" : "text-gray-400 hover:text-white"
            }`}
          >
            <Trophy size={18} className={activeTab === "leaderboard" ? "animate-bounce" : ""} />
            <span className="text-[9px] mt-0.5 tracking-wider uppercase">Leaderboard</span>
          </button>

          {/* Primary Play Tab (Elevated Center Bubble) */}
          <div className="relative -mt-5">
            <button
              onClick={() => {
                audio.playTick();
                setActiveTab("play");
              }}
              className={`w-12 h-12 rounded-full flex items-center justify-center shadow-lg transition-transform hover:scale-105 active:scale-95 bg-transparent border-0 outline-none ${
                activeTab === "play"
                  ? "bg-gradient-to-tr from-gold-400 to-gold-600 text-black shadow-gold-500/30 font-black"
                  : "bg-[#0b212f] text-gray-400 border border-[#102e3f]"
              }`}
            >
              <Trophy size={20} fill={activeTab === "play" ? "currentColor" : "none"} />
            </button>
            <span className="text-[9px] uppercase tracking-wider text-center block mt-0.5 font-bold text-gold-400">
              Play
            </span>
          </div>

          {/* Profile Tab */}
          <button
            onClick={() => {
              audio.playTick();
              setActiveTab("profile");
            }}
            className={`flex flex-col items-center justify-center py-1 bg-transparent border-0 outline-none ${
              activeTab === "profile" ? "text-gold-400 font-extrabold" : "text-gray-400 hover:text-white"
            }`}
          >
            <User size={18} />
            <span className="text-[9px] mt-0.5 tracking-wider uppercase">Profile</span>
          </button>

        </div>
      </div>

      {/* --- FOOTER STATEMENT BLOCK --- */}
      <footer className="mt-auto border-t border-navy-900 bg-navy-950/40 py-4 text-center">
        <div className="max-w-7xl mx-auto px-4 flex flex-col md:flex-row items-center justify-between gap-2 text-[10px] md:text-xs text-navy-500 font-bold uppercase tracking-wider">
          <p>© 2026 Royal Bingo Club. All rights reserved.</p>
          <div className="flex items-center gap-4">
            <span>Secure Server RNG Validated</span>
            <span>Autoplay Activated</span>
          </div>
        </div>
      </footer>

    </div>
  );
}
