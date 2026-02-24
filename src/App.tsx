import React, { useState, useEffect, useCallback, useRef } from 'react';
import { io, Socket } from 'socket.io-client';
import { 
  Trophy, 
  Settings, 
  Play, 
  Square, 
  Users, 
  Heart, 
  Gift, 
  MessageSquare,
  Zap,
  RefreshCw,
  Sword,
  Shield,
  Skull
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';

interface TikTokEvent {
  uniqueId: string;
  nickname: string;
  profilePictureUrl: string;
  comment?: string;
  giftName?: string;
  repeatCount?: number;
  likeCount?: number;
  diamondCount?: number;
}

interface Player {
  uniqueId: string;
  nickname: string;
  profilePictureUrl: string;
  health: number;
  maxHealth: number;
  lastAction: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  isDead: boolean;
  lastAttackTime: number;
  lastHealTime: number;
  team?: 'blue' | 'red';
}

interface FloatingText {
  id: string;
  text: string;
  type: 'attack' | 'heal' | 'system' | 'gift' | 'collision';
  x: number;
  y: number;
}

interface GameSettings {
  initialHealth: number;
  maxParticipants: number;
  collisionDamage: number;
  attackDamage: number;
  healAmountHeart: number;
  healAmountGiftMultiplier: number;
  joinCommand: string;
  attackCommand: string;
  moveSpeed: number;
  gameMode: 'survival' | 'versus';
  isTeamMode: boolean;
}

interface GameState {
  players: Record<string, Player>;
  logs: { id: string; text: string; type: 'attack' | 'heal' | 'system' | 'gift' | 'collision' }[];
  floatingTexts: FloatingText[];
  totalParticipants: number;
  phase: 'lobby' | 'playing' | 'victory';
  winner?: Player;
  settings: GameSettings;
}

const DEFAULT_SETTINGS: GameSettings = {
  initialHealth: 500,
  maxParticipants: 40,
  collisionDamage: 5,
  attackDamage: 10,
  healAmountHeart: 10,
  healAmountGiftMultiplier: 10,
  joinCommand: '00',
  attackCommand: '1',
  moveSpeed: 0.2,
  gameMode: 'survival',
  isTeamMode: false
};

const MAX_FLOATING_TEXTS = 20;
const COLLISION_DISTANCE = 5; 
const ATTACK_COOLDOWN = 1000;
const HEAL_COOLDOWN = 500;
const LOG_THROTTLE = 2000;

export default function App() {
  const [socket, setSocket] = useState<Socket | null>(null);
  const [tiktokId, setTiktokId] = useState('');
  const [status, setStatus] = useState<'disconnected' | 'connecting' | 'connected' | 'error'>('disconnected');
  const [errorMessage, setErrorMessage] = useState('');
  const [showSettings, setShowSettings] = useState(false);
  
  const [gameState, setGameState] = useState<GameState>({
    players: {},
    logs: [],
    floatingTexts: [],
    totalParticipants: 0,
    phase: 'lobby',
    settings: DEFAULT_SETTINGS
  });

  const lastLogTimes = useRef<Record<string, string>>({}); // uniqueId:text -> timestamp

  useEffect(() => {
    const newSocket = io();
    setSocket(newSocket);

    newSocket.on('tiktok-status', (data) => {
      if (data.status === 'connected') {
        setStatus('connected');
        addLog('Đã kết nối với TikTok!', 'system');
      } else if (data.status === 'error') {
        setStatus('error');
        setErrorMessage(data.message);
      } else if (data.status === 'disconnected') {
        setStatus('disconnected');
      }
    });

    newSocket.on('tiktok-chat', (data: TikTokEvent) => {
      handleGameAction(data, 'chat');
    });

    newSocket.on('tiktok-gift', (data: TikTokEvent) => {
      handleGameAction(data, 'gift');
    });

    newSocket.on('tiktok-like', (data: TikTokEvent) => {
      handleGameAction(data, 'like');
    });

    newSocket.on('tiktok-member', (data: TikTokEvent) => {
      handleGameAction(data, 'member');
    });

    newSocket.on('tiktok-follow', (data: TikTokEvent) => {
      handleGameAction(data, 'follow');
    });

    newSocket.on('tiktok-share', (data: TikTokEvent) => {
      handleGameAction(data, 'share');
    });

    return () => {
      newSocket.disconnect();
    };
  }, []);

  useEffect(() => {
    const gameLoop = setInterval(() => {
      setGameState(prev => {
        if (prev.phase !== 'playing') return prev;
        
        const players = { ...prev.players };
        const playerIds = Object.keys(players);
        let changed = false;

        // 1. Movement & Boundary Check
        playerIds.forEach(id => {
          const p = players[id];
          if (!p.isDead) {
            // Mutual attraction to other players
            playerIds.forEach(otherId => {
              if (id === otherId) return;
              const other = players[otherId];
              if (other.isDead) return;

              const dx = other.x - p.x;
              const dy = other.y - p.y;
              const dist = Math.sqrt(dx * dx + dy * dy);

              if (dist > 2 && dist < 50) {
                const force = 0.001; // Increased from 0.0005
                p.vx += (dx / dist) * force;
                p.vy += (dy / dist) * force;
              }
            });

            // Slight pull to center to prevent drifting off-screen
            const cdx = 50 - p.x;
            const cdy = 50 - p.y;
            p.vx += cdx * 0.0001;
            p.vy += cdy * 0.0001;

            // Apply damping (friction) to stabilize movement
            p.vx *= 0.95;
            p.vy *= 0.95;

            // Cap speed
            const speed = Math.sqrt(p.vx * p.vx + p.vy * p.vy);
            if (speed > prev.settings.moveSpeed * 2) {
              p.vx = (p.vx / speed) * prev.settings.moveSpeed * 2;
              p.vy = (p.vy / speed) * prev.settings.moveSpeed * 2;
            }

            p.x += p.vx;
            p.y += p.vy;

            // Bounce off walls
            if (p.x < 5 || p.x > 95) {
              p.vx *= -0.5; // Lose energy on bounce
              p.x = Math.max(5, Math.min(95, p.x));
            }
            if (p.y < 5 || p.y > 95) {
              p.vy *= -0.5; // Lose energy on bounce
              p.y = Math.max(5, Math.min(95, p.y));
            }

            changed = true;
          }
        });

        // 2. Collision Detection (Deals 5 HP damage)
        for (let i = 0; i < playerIds.length; i++) {
          for (let j = i + 1; j < playerIds.length; j++) {
            const p1 = players[playerIds[i]];
            const p2 = players[playerIds[j]];

            if (p1.isDead || p2.isDead) continue;

            const dx = p1.x - p2.x;
            const dy = p1.y - p2.y;
            const distance = Math.sqrt(dx * dx + dy * dy);

            if (distance < COLLISION_DISTANCE) {
              const angle = Math.atan2(dy, dx);
              
              // Separate players to prevent overlap
              const overlap = COLLISION_DISTANCE - distance;
              const separationX = (Math.cos(angle) * overlap) / 2;
              const separationY = (Math.sin(angle) * overlap) / 2;
              
              p1.x = Math.max(5, Math.min(95, p1.x + separationX));
              p1.y = Math.max(5, Math.min(95, p1.y + separationY));
              p2.x = Math.max(5, Math.min(95, p2.x - separationX));
              p2.y = Math.max(5, Math.min(95, p2.y - separationY));

              // Collision damage (only if not on the same team)
              const isTeammate = prev.settings.isTeamMode && p1.team === p2.team;
              
              if (!isTeammate) {
                p1.health = Math.max(0, p1.health - prev.settings.collisionDamage);
                p2.health = Math.max(0, p2.health - prev.settings.collisionDamage);
                
                if (p1.health === 0) p1.isDead = true;
                if (p2.health === 0) p2.isDead = true;
              }

              // Bounce away from each other
              p1.vx = Math.cos(angle) * prev.settings.moveSpeed;
              p1.vy = Math.sin(angle) * prev.settings.moveSpeed;
              p2.vx = -Math.cos(angle) * prev.settings.moveSpeed;
              p2.vy = -Math.sin(angle) * prev.settings.moveSpeed;
              
              changed = true;
            }
          }
        }

        const alivePlayers = playerIds.filter(id => !players[id].isDead);
        
        if (prev.settings.isTeamMode) {
          const aliveTeams = new Set(alivePlayers.map(id => players[id].team));
          if (aliveTeams.size === 1 && playerIds.length > 1) {
            const winnerTeam = Array.from(aliveTeams)[0];
            const mvp = alivePlayers
              .map(id => players[id])
              .sort((a, b) => b.health - a.health)[0];
            
            const newLog = { id: Math.random().toString(), text: `🏆 PHE ${winnerTeam?.toUpperCase()} CHIẾN THẮNG!`, type: 'system' as const };
            return { ...prev, phase: 'victory', winner: mvp, logs: [newLog, ...prev.logs].slice(0, 8) };
          }
        } else {
          if (alivePlayers.length === 1 && playerIds.length > 1) {
            const winner = players[alivePlayers[0]];
            const newLog = { id: Math.random().toString(), text: `🏆 ${winner.nickname} CHIẾN THẮNG!`, type: 'system' as const };
            return { ...prev, phase: 'victory', winner, logs: [newLog, ...prev.logs].slice(0, 8) };
          }
        }

        return changed ? { ...prev, players } : prev;
      });
    }, 50);

    // Cleanup floating texts
    const cleanupInterval = setInterval(() => {
      setGameState(prev => ({
        ...prev,
        floatingTexts: prev.floatingTexts.slice(0, -1)
      }));
    }, 2000);

    return () => {
      clearInterval(gameLoop);
      clearInterval(cleanupInterval);
    };
  }, []);

  const addFloatingText = (text: string, type: FloatingText['type'], x: number, y: number) => {
    setGameState(prev => ({
      ...prev,
      floatingTexts: [{ id: Math.random().toString(), text, type, x, y }, ...prev.floatingTexts].slice(0, MAX_FLOATING_TEXTS)
    }));
  };

  const addLog = (text: string, type: 'attack' | 'heal' | 'system' | 'gift' | 'collision', userId?: string) => {
    if (userId) {
      const key = `${userId}:${text}`;
      const now = Date.now();
      const lastTime = parseInt(lastLogTimes.current[key] || '0');
      if (now - lastTime < LOG_THROTTLE) return;
      lastLogTimes.current[key] = now.toString();
    }

    setGameState(prev => ({
      ...prev,
      logs: [{ id: Math.random().toString(), text, type }, ...prev.logs].slice(0, 8)
    }));
  };

  const handleGameAction = useCallback((data: TikTokEvent, eventType: 'chat' | 'gift' | 'like' | 'member' | 'follow' | 'share') => {
    setGameState(prev => {
      const players = { ...prev.players };
      let player = players[data.uniqueId];

      // New player joins
      if (!player) {
        // Only allow joining in lobby phase
        if (prev.phase !== 'lobby') {
          return prev;
        }

        // Only allow joining via join command or team selection commands
        const comment = data.comment?.trim();
        if (eventType !== 'chat') {
          return prev;
        }

        let team: 'blue' | 'red' | undefined;
        if (prev.settings.isTeamMode) {
          if (comment === 'D1') {
            team = 'blue';
          } else if (comment === 'D2') {
            team = 'red';
          } else if (comment === prev.settings.joinCommand) {
            // Auto-balance if using generic join command
            const blueCount = (Object.values(players) as Player[]).filter(p => p.team === 'blue').length;
            const redCount = (Object.values(players) as Player[]).filter(p => p.team === 'red').length;
            team = blueCount <= redCount ? 'blue' : 'red';
          } else {
            return prev;
          }
        } else {
          if (comment !== prev.settings.joinCommand) {
            return prev;
          }
        }

        if (Object.keys(players).length >= prev.settings.maxParticipants) {
          const deadPlayerId = Object.keys(players).find(id => players[id].isDead);
          if (deadPlayerId) delete players[deadPlayerId];
          else return prev;
        }

        player = {
          uniqueId: data.uniqueId,
          nickname: data.nickname,
          profilePictureUrl: data.profilePictureUrl,
          health: prev.settings.initialHealth,
          maxHealth: prev.settings.initialHealth,
          lastAction: team ? `Gia nhập phe ${team === 'blue' ? 'BLUE' : 'RED'}!` : 'Vừa tham gia!',
          x: Math.random() * 85 + 7.5, 
          y: Math.random() * 85 + 7.5,
          vx: (Math.random() - 0.5) * prev.settings.moveSpeed,
          vy: (Math.random() - 0.5) * prev.settings.moveSpeed,
          isDead: false,
          lastAttackTime: 0,
          lastHealTime: 0,
          team
        };
        players[data.uniqueId] = player;
        
        // Update logs directly to avoid nested state updates
        const newLog = { id: Math.random().toString(), text: `${data.nickname} đã tham gia!`, type: 'system' as const };
        const newLogs = [newLog, ...prev.logs].slice(0, 8);

        return {
          ...prev,
          players,
          logs: newLogs,
          totalParticipants: Object.keys(players).length
        };
      }

      if (player.isDead) {
        if (prev.settings.gameMode === 'versus') {
          return prev; // No actions allowed if dead in versus mode
        }
        // In survival mode, only gift, follow, and share can respawn
        if (eventType !== 'gift' && eventType !== 'follow' && eventType !== 'share') {
          return prev;
        }
      }

      // Actions only allowed in playing phase
      if (prev.phase !== 'playing') {
        return { ...prev, players };
      }

      const now = Date.now();
      let newLogs = [...prev.logs];

      if (eventType === 'chat') {
        const comment = data.comment?.trim();
        if (comment === prev.settings.attackCommand) {
          // Attack Cooldown
          if (now - player.lastAttackTime < ATTACK_COOLDOWN) return prev;
          player.lastAttackTime = now;

          const otherIds = Object.keys(players).filter(id => {
            const p = players[id];
            if (id === data.uniqueId || p.isDead) return false;
            if (prev.settings.isTeamMode && p.team === player.team) return false;
            return true;
          });

          if (otherIds.length > 0) {
            const targetId = otherIds[Math.floor(Math.random() * otherIds.length)];
            const damage = prev.settings.attackDamage;
            players[targetId].health = Math.max(0, players[targetId].health - damage);
            
            if (players[targetId].health === 0) {
              players[targetId].isDead = true;
              newLogs = [{ id: Math.random().toString(), text: `${player.nickname} hạ gục ${players[targetId].nickname}!`, type: 'attack' as const }, ...newLogs].slice(0, 8);
            }
            player.lastAction = `⚔️ Tấn công!`;
            addFloatingText(`⚔️ Tấn công!`, 'attack', player.x, player.y);
          }
        } else {
          player.lastAction = data.comment || '';
        }
      } else if (eventType === 'gift') {
        // Heal Cooldown
        if (now - player.lastHealTime < HEAL_COOLDOWN) return prev;
        player.lastHealTime = now;

        const coinValue = data.diamondCount || 1;
        const healAmount = coinValue * prev.settings.healAmountGiftMultiplier * (data.repeatCount || 1);
        const wasDead = player.isDead;
        player.health = Math.min(player.maxHealth * 2, player.health + healAmount); // Can over-heal
        player.isDead = false; 
        player.lastAction = wasDead ? '✨ Hồi sinh!' : `💚 +${healAmount}`;
        addFloatingText(player.lastAction, 'gift', player.x, player.y);
        newLogs = [{ id: Math.random().toString(), text: `${player.nickname} ${wasDead ? 'hồi sinh' : 'hồi máu'}!`, type: 'gift' as const }, ...newLogs].slice(0, 8);
      } else if (eventType === 'like') {
        // Heal Cooldown
        if (now - player.lastHealTime < HEAL_COOLDOWN) return prev;
        player.lastHealTime = now;

        const healAmount = prev.settings.healAmountHeart;
        player.health = Math.min(player.maxHealth * 2, player.health + healAmount);
        player.lastAction = `❤️ +${healAmount}`;
        addFloatingText(`❤️ +${healAmount}`, 'heal', player.x, player.y);
      } else if (eventType === 'follow' || eventType === 'share') {
        // Respawn logic for survival mode
        const wasDead = player.isDead;
        if (wasDead) {
          player.health = prev.settings.initialHealth;
          player.isDead = false;
          player.lastAction = eventType === 'follow' ? '✨ Follow Hồi sinh!' : '✨ Share Hồi sinh!';
          addFloatingText(player.lastAction, 'system', player.x, player.y);
          newLogs = [{ id: Math.random().toString(), text: `${player.nickname} đã hồi sinh nhờ ${eventType === 'follow' ? 'Follow' : 'Share'}!`, type: 'system' as const }, ...newLogs].slice(0, 8);
        } else {
          // Small heal if already alive
          const healAmount = 50;
          player.health = Math.min(player.maxHealth * 2, player.health + healAmount);
          player.lastAction = eventType === 'follow' ? '💙 Follow +50' : '💙 Share +50';
          addFloatingText(player.lastAction, 'heal', player.x, player.y);
        }
      }

      return {
        ...prev,
        players,
        logs: newLogs,
        totalParticipants: Object.keys(players).length
      };
    });
  }, []);

  const connectTiktok = () => {
    if (!tiktokId || !socket) return;
    setStatus('connecting');
    socket.emit('connect-tiktok', tiktokId);
  };

  const disconnectTiktok = () => {
    if (socket) {
      socket.emit('disconnect-tiktok');
    }
  };

  const startGame = () => {
    setGameState(prev => ({ ...prev, phase: 'playing' }));
    addLog('Trò chơi bắt đầu! Không thể tham gia thêm.', 'system');
  };

  const resetGame = () => {
    setGameState(prev => ({
      ...prev,
      players: {},
      logs: [],
      floatingTexts: [],
      totalParticipants: 0,
      phase: 'lobby',
      winner: undefined
    }));
    lastLogTimes.current = {};
  };

  const restartMatch = () => {
    setGameState(prev => {
      const newPlayers = { ...prev.players };
      const playerIds = Object.keys(newPlayers);
      
      playerIds.forEach((id, index) => {
        newPlayers[id].health = prev.settings.initialHealth;
        newPlayers[id].isDead = false;
        newPlayers[id].x = Math.random() * 85 + 7.5;
        newPlayers[id].y = Math.random() * 85 + 7.5;
        newPlayers[id].vx = (Math.random() - 0.5) * prev.settings.moveSpeed;
        newPlayers[id].vy = (Math.random() - 0.5) * prev.settings.moveSpeed;
        newPlayers[id].lastAction = 'Trận mới!';
        
        if (prev.settings.isTeamMode) {
          newPlayers[id].team = index % 2 === 0 ? 'blue' : 'red';
        } else {
          newPlayers[id].team = undefined;
        }
      });
      return {
        ...prev,
        players: newPlayers,
        phase: 'playing',
        winner: undefined,
        logs: [{ id: Math.random().toString(), text: 'Trận đấu được bắt đầu lại!', type: 'system' as const }, ...prev.logs].slice(0, 8)
      };
    });
  };

  return (
    <div className="min-h-screen bg-[#020617] text-white font-sans overflow-hidden flex flex-col">
      {/* Top Bar Stats */}
      <header className="p-4 bg-slate-900/80 backdrop-blur-xl border-b border-white/5 flex items-center justify-between z-50">
        <div className="flex items-center gap-4">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 bg-gradient-to-br from-pink-500 to-violet-600 rounded-lg flex items-center justify-center shadow-lg shadow-pink-500/20">
              <Zap size={16} className="text-white" />
            </div>
            <div>
              <h1 className="text-sm font-black tracking-tighter uppercase italic">TikTok <span className="text-pink-500">Survivor</span></h1>
              <div className="flex items-center gap-1.5 text-[9px] uppercase tracking-widest text-slate-500 font-bold">
                <span className={`w-1 h-1 rounded-full ${status === 'connected' ? 'bg-green-500 animate-pulse' : 'bg-slate-700'}`} />
                {status === 'connected' ? `Live: ${tiktokId}` : 'Offline'}
              </div>
            </div>
          </div>

          <div className="h-8 w-px bg-white/10 mx-2" />

          <div className="flex items-center gap-6">
            <div className="flex flex-col">
              <span className="text-[8px] uppercase text-slate-500 font-bold tracking-widest">Người chơi</span>
              <span className="text-lg font-black italic text-white leading-none">{gameState.totalParticipants}</span>
            </div>
            <div className="flex flex-col">
              <span className="text-[8px] uppercase text-slate-500 font-bold tracking-widest">Đang sống</span>
              <span className="text-lg font-black italic text-green-400 leading-none">
                {(Object.values(gameState.players) as Player[]).filter(p => !p.isDead).length}
              </span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-3">
          {gameState.phase === 'lobby' && gameState.totalParticipants > 0 && (
            <button 
              onClick={startGame}
              className="px-4 py-2 bg-green-600 hover:bg-green-500 rounded-xl transition-all text-white text-[10px] font-black uppercase tracking-widest flex items-center gap-2 shadow-lg shadow-green-500/20"
            >
              <Play size={14} />
              Bắt đầu
            </button>
          )}

          <button 
            onClick={() => setShowSettings(true)}
            className="p-2.5 bg-white/5 hover:bg-white/10 rounded-xl transition-all text-slate-400 hover:text-white border border-white/5"
          >
            <Settings size={18} />
          </button>

          <button 
            onClick={resetGame}
            className="p-2.5 bg-white/5 hover:bg-white/10 rounded-xl transition-all text-slate-400 hover:text-white border border-white/5"
          >
            <RefreshCw size={18} />
          </button>
          
          <div className="flex items-center gap-2 bg-slate-950/50 border border-white/5 rounded-xl p-1 pr-3">
            <input 
              type="text" 
              placeholder="TikTok ID"
              className="bg-transparent border-none px-3 py-1.5 text-xs focus:ring-0 outline-none w-32 font-medium"
              value={tiktokId}
              onChange={(e) => setTiktokId(e.target.value)}
              disabled={status === 'connected' || status === 'connecting'}
            />
            {status === 'connected' ? (
              <button onClick={disconnectTiktok} className="text-[10px] font-bold uppercase text-red-500 hover:text-red-400">Dừng</button>
            ) : (
              <button onClick={connectTiktok} disabled={!tiktokId || status === 'connecting'} className="text-[10px] font-bold uppercase text-green-500 hover:text-green-400">
                {status === 'connecting' ? '...' : 'Live'}
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="flex-1 relative overflow-hidden bg-slate-950">
        {/* Victory Screen */}
        {gameState.phase === 'victory' && gameState.winner && (
          <div className="absolute inset-0 z-[60] flex items-center justify-center bg-slate-950/95 backdrop-blur-2xl">
            <motion.div 
              initial={{ scale: 0.5, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              className="text-center"
            >
              <div className="relative mb-8 inline-block">
                <motion.div 
                  animate={{ rotate: 360 }}
                  transition={{ duration: 10, repeat: Infinity, ease: 'linear' }}
                  className="absolute -inset-8 border-4 border-dashed border-yellow-500/30 rounded-full"
                />
                <div className="relative w-48 h-48 rounded-full overflow-hidden border-8 border-yellow-500 shadow-[0_0_50px_rgba(234,179,8,0.5)]">
                  <img 
                    src={gameState.winner.profilePictureUrl} 
                    alt={gameState.winner.nickname} 
                    className="w-full h-full object-cover"
                    referrerPolicy="no-referrer"
                  />
                </div>
                <motion.div 
                  initial={{ y: 20, opacity: 0 }}
                  animate={{ y: 0, opacity: 1 }}
                  transition={{ delay: 0.5 }}
                  className="absolute -top-6 -right-6 bg-yellow-500 text-slate-950 p-4 rounded-2xl shadow-2xl rotate-12"
                >
                  <Trophy size={32} />
                </motion.div>
              </div>

              <motion.h2 
                initial={{ y: 20, opacity: 0 }}
                animate={{ y: 0, opacity: 1 }}
                transition={{ delay: 0.3 }}
                className="text-6xl font-black italic uppercase tracking-tighter text-white mb-2"
              >
                Người <span className="text-yellow-500">Chiến Thắng</span>
              </motion.h2>
              <motion.h3 
                initial={{ y: 20, opacity: 0 }}
                animate={{ y: 0, opacity: 1 }}
                transition={{ delay: 0.4 }}
                className="text-3xl font-black text-yellow-500 uppercase tracking-widest mb-12"
              >
                {gameState.winner.nickname}
              </motion.h3>

              <div className="flex flex-col sm:flex-row items-center justify-center gap-4">
                <motion.button
                  initial={{ y: 20, opacity: 0 }}
                  animate={{ y: 0, opacity: 1 }}
                  transition={{ delay: 0.6 }}
                  onClick={restartMatch}
                  className="px-12 py-5 bg-yellow-500 text-slate-950 rounded-2xl font-black uppercase tracking-[0.2em] text-sm hover:bg-yellow-400 transition-colors shadow-2xl flex items-center gap-3"
                >
                  <Play size={20} fill="currentColor" />
                  Chơi lại ngay
                </motion.button>

                <motion.button
                  initial={{ y: 20, opacity: 0 }}
                  animate={{ y: 0, opacity: 1 }}
                  transition={{ delay: 0.7 }}
                  onClick={resetGame}
                  className="px-12 py-5 bg-white/10 text-white border border-white/10 rounded-2xl font-black uppercase tracking-[0.2em] text-sm hover:bg-white/20 transition-colors shadow-2xl"
                >
                  Quay lại sảnh chờ
                </motion.button>
              </div>
            </motion.div>
          </div>
        )}

        {/* Lobby Page */}
        {gameState.phase === 'lobby' ? (
          <div className="absolute inset-0 z-40 bg-slate-950 flex flex-col">
            {/* Lobby Header */}
            <div className="p-8 border-b border-white/5 bg-slate-900/50 backdrop-blur-xl flex items-center justify-between">
              <div className="flex items-center gap-6">
                <div className="w-16 h-16 bg-pink-500/20 rounded-2xl flex items-center justify-center shadow-lg shadow-pink-500/20">
                  <Users size={32} className="text-pink-500" />
                </div>
                <div>
                  <h2 className="text-3xl font-black italic uppercase tracking-tighter text-white">Sảnh chờ trận đấu</h2>
                  <p className="text-slate-400 text-xs font-bold uppercase tracking-widest">
                    Comment <span className="text-white">"{gameState.settings.joinCommand}"</span> để tham gia • Tối đa {gameState.settings.maxParticipants} người
                    {gameState.settings.isTeamMode && (
                      <span className="ml-3 px-2 py-0.5 bg-blue-500/20 text-blue-400 border border-blue-500/30 rounded text-[9px] font-black italic">TEAM MODE ON</span>
                    )}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-8">
                <div className="text-right">
                  <span className="text-[10px] uppercase text-slate-500 font-black tracking-widest block">Người chơi đã sẵn sàng</span>
                  <span className="text-4xl font-black italic text-white leading-none">{gameState.totalParticipants}</span>
                </div>
                
                {gameState.totalParticipants > 0 && (
                  <button 
                    onClick={startGame}
                    className="px-8 py-4 bg-gradient-to-r from-pink-500 to-violet-600 hover:from-pink-400 hover:to-violet-500 rounded-2xl font-black uppercase tracking-widest text-sm shadow-xl shadow-pink-500/20 transition-all flex items-center gap-3"
                  >
                    <Play size={20} fill="currentColor" />
                    Bắt đầu ngay
                  </button>
                )}
              </div>
            </div>

            {/* Player List Grid */}
            <div className="flex-1 p-8 overflow-y-auto custom-scrollbar">
              {gameState.totalParticipants > 0 ? (
                <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4">
                  <AnimatePresence>
                    {(Object.values(gameState.players) as Player[]).map((p, i) => (
                      <motion.div
                        key={p.uniqueId}
                        initial={{ opacity: 0, y: 20 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ delay: i * 0.05 }}
                        className="bg-slate-900/50 border border-white/5 p-4 rounded-2xl flex items-center gap-4 hover:border-pink-500/30 transition-colors group"
                      >
                        <div className="relative">
                          <img 
                            src={p.profilePictureUrl} 
                            alt={p.nickname} 
                            className={`w-12 h-12 rounded-xl object-cover border-2 group-hover:border-pink-500/50 transition-colors ${
                              p.team === 'blue' ? 'border-blue-500 shadow-[0_0_10px_rgba(59,130,246,0.3)]' : 
                              p.team === 'red' ? 'border-red-500 shadow-[0_0_10px_rgba(239,68,68,0.3)]' : 
                              'border-white/10'
                            }`}
                            referrerPolicy="no-referrer"
                          />
                          <div className={`absolute -top-2 -left-2 w-5 h-5 border rounded-full flex items-center justify-center text-[10px] font-black ${
                            p.team === 'blue' ? 'bg-blue-600 border-blue-400 text-white' : 
                            p.team === 'red' ? 'bg-red-600 border-red-400 text-white' : 
                            'bg-slate-800 border-white/10 text-slate-400'
                          }`}>
                            {i + 1}
                          </div>
                        </div>
                        <div className="flex-1 min-w-0">
                          <h4 className={`text-sm font-black truncate uppercase tracking-tight italic ${
                            p.team === 'blue' ? 'text-blue-400' : 
                            p.team === 'red' ? 'text-red-400' : 
                            'text-white'
                          }`}>{p.nickname}</h4>
                          <div className="flex items-center gap-1.5 mt-0.5">
                            <span className={`w-1.5 h-1.5 rounded-full animate-pulse ${
                              p.team === 'blue' ? 'bg-blue-500' : 
                              p.team === 'red' ? 'bg-red-500' : 
                              'bg-green-500'
                            }`} />
                            <span className="text-[9px] font-bold text-slate-500 uppercase tracking-widest">
                              {p.team ? `Phe ${p.team === 'blue' ? 'Blue' : 'Red'}` : 'Đã sẵn sàng'}
                            </span>
                          </div>
                        </div>
                      </motion.div>
                    ))}
                  </AnimatePresence>
                </div>
              ) : (
                <div className="h-full flex flex-col items-center justify-center text-center">
                  <div className="w-24 h-24 border-4 border-dashed border-slate-800 rounded-full flex items-center justify-center mb-6 animate-spin-slow">
                    <Users size={40} className="text-slate-800" />
                  </div>
                  <h3 className="text-xl font-black italic uppercase tracking-tighter text-slate-700">Đang đợi người chơi đầu tiên...</h3>
                  <p className="text-slate-800 text-xs font-bold uppercase tracking-widest mt-2">Hãy comment "00" để xuất hiện tại đây</p>
                </div>
              )}
            </div>

            {/* Lobby Footer */}
            <div className="p-6 border-t border-white/5 bg-slate-900/30 text-center">
              <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-slate-600">
                Trò chơi sẽ bắt đầu khi chủ phòng nhấn nút "Bắt đầu ngay"
              </p>
            </div>
          </div>
        ) : (
          <>
            {/* Battle Arena */}
        <div className="absolute inset-0 bg-[url('https://www.transparenttextures.com/patterns/carbon-fibre.png')] opacity-20" />
        
        {/* Team Zones Background */}
        {gameState.settings.isTeamMode && (
          <div className="absolute inset-0 flex pointer-events-none overflow-hidden">
            <div className="flex-1 bg-blue-500/5 relative">
              <div className="absolute top-8 left-1/2 -translate-x-1/2 opacity-20 select-none">
                <span className="text-[120px] font-black italic uppercase tracking-tighter text-blue-500/20">BLUE</span>
              </div>
            </div>
            <div className="w-px bg-white/10 relative z-10">
              <div className="absolute top-0 bottom-0 left-1/2 -translate-x-1/2 w-8 bg-gradient-to-r from-blue-500/10 via-white/5 to-red-500/10 blur-xl" />
            </div>
            <div className="flex-1 bg-red-500/5 relative">
              <div className="absolute top-8 left-1/2 -translate-x-1/2 opacity-20 select-none">
                <span className="text-[120px] font-black italic uppercase tracking-tighter text-red-500/20">RED</span>
              </div>
            </div>
          </div>
        )}

        {/* Grid Background */}
        <div className="absolute inset-0 pointer-events-none">
          <div className="w-full h-full border border-white/5 grid grid-cols-8 grid-rows-8">
            {Array.from({ length: 64 }).map((_, i) => (
              <div key={i} className="border border-white/5" />
            ))}
          </div>
        </div>

        {/* Floating Texts Layer */}
        <div className="absolute inset-0 pointer-events-none z-30">
          <AnimatePresence>
            {gameState.floatingTexts.map((ft) => (
              <motion.div
                key={ft.id}
                initial={{ opacity: 0, y: 0, scale: 0.5 }}
                animate={{ opacity: 1, y: -40, scale: 1.2 }}
                exit={{ opacity: 0, scale: 0.8 }}
                className={`absolute -translate-x-1/2 -translate-y-1/2 text-[10px] font-black uppercase px-2 py-0.5 rounded-md shadow-2xl whitespace-nowrap border ${
                  ft.type === 'attack' || ft.type === 'collision' ? 'bg-red-600 border-red-400 text-white' :
                  ft.type === 'gift' || ft.type === 'heal' ? 'bg-green-600 border-green-400 text-white' :
                  'bg-white text-black border-slate-300'
                }`}
                style={{ left: `${ft.x}%`, top: `${ft.y}%` }}
              >
                {ft.text}
              </motion.div>
            ))}
          </AnimatePresence>
        </div>

        {/* Players Layer */}
        <div className="absolute inset-0 p-12">
          <AnimatePresence>
            {(Object.values(gameState.players) as Player[]).map((player) => (
              <motion.div
                key={player.uniqueId}
                initial={{ scale: 0, opacity: 0 }}
                animate={{ 
                  scale: player.isDead ? 0.8 : (0.8 + (player.health / player.maxHealth) * 0.6), 
                  opacity: player.isDead ? 0.3 : 1,
                  x: `${player.x}%`,
                  y: `${player.y}%`,
                }}
                exit={{ scale: 0, opacity: 0 }}
                transition={{ type: 'spring', stiffness: 100, damping: 15 }}
                className="absolute -translate-x-1/2 -translate-y-1/2 group"
                style={{ left: `${player.x}%`, top: `${player.y}%` }}
              >
                {/* Player Bubble */}
                <div className="relative">
                  {/* Health Ring */}
                  <svg className="w-20 h-20 -rotate-90">
                    <circle
                      cx="40"
                      cy="40"
                      r="36"
                      className="stroke-slate-800 fill-none"
                      strokeWidth="4"
                    />
                    <motion.circle
                      cx="40"
                      cy="40"
                      r="36"
                      className={`fill-none transition-all duration-500 ${
                        player.health / player.maxHealth > 0.5 ? 'stroke-green-500' :
                        player.health / player.maxHealth > 0.2 ? 'stroke-yellow-500' : 'stroke-red-500'
                      }`}
                      strokeWidth="4"
                      strokeDasharray="226.19"
                      animate={{ strokeDashoffset: 226.19 * (1 - Math.min(1, player.health / player.maxHealth)) }}
                    />
                  </svg>

                  {/* Avatar */}
                  <div className={`absolute inset-1.5 rounded-full overflow-hidden border-2 bg-slate-800 shadow-2xl ${
                    player.team === 'blue' ? 'border-blue-500 shadow-blue-500/20' : 
                    player.team === 'red' ? 'border-red-500 shadow-red-500/20' : 
                    'border-white/10'
                  }`}>
                    <img 
                      src={player.profilePictureUrl} 
                      alt={player.nickname} 
                      className={`w-full h-full object-cover ${player.isDead ? 'grayscale' : ''}`}
                      referrerPolicy="no-referrer"
                    />
                    
                    {/* Health Overlay - Large Number */}
                    <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/30">
                      <span className="text-xl font-black italic drop-shadow-[0_2px_4px_rgba(0,0,0,1)] text-white leading-none">
                        {Math.ceil(player.health)}
                      </span>
                      <span className="text-[7px] font-black uppercase text-white/70 drop-shadow-md tracking-tighter">HP</span>
                    </div>
                  </div>

                  {/* Name Tag */}
                  <div className="absolute -bottom-5 left-1/2 -translate-x-1/2 whitespace-nowrap">
                    <div className={`backdrop-blur-md border px-1.5 py-0 rounded-md shadow-lg ${
                      player.team === 'blue' ? 'bg-blue-600/90 border-blue-400' : 
                      player.team === 'red' ? 'bg-red-600/90 border-red-400' : 
                      'bg-slate-900/90 border-white/10'
                    }`}>
                      <span className="text-[8px] font-bold uppercase tracking-tight text-white">
                        {player.nickname}
                      </span>
                    </div>
                  </div>

                  {/* Status Bubble / Action Feedback */}
                  <AnimatePresence>
                    {player.lastAction && (
                      <motion.div
                        initial={{ opacity: 0, y: 10, scale: 0.5 }}
                        animate={{ opacity: 1, y: -15, scale: 1 }}
                        exit={{ opacity: 0, scale: 0.5 }}
                        key={player.lastAction}
                        className={`absolute -top-6 left-1/2 -translate-x-1/2 text-[9px] font-black uppercase px-2 py-0.5 rounded-md shadow-2xl whitespace-nowrap z-20 border ${
                          player.lastAction.includes('⚔️') || player.lastAction.includes('💥') ? 'bg-red-600 border-red-400 text-white' :
                          player.lastAction.includes('✨') || player.lastAction.includes('💚') || player.lastAction.includes('❤️') ? 'bg-green-600 border-green-400 text-white' :
                          'bg-white text-black border-slate-300'
                        }`}
                      >
                        {player.lastAction}
                      </motion.div>
                    )}
                  </AnimatePresence>

                  {/* Dead Icon */}
                  {player.isDead && (
                    <div className="absolute inset-0 flex items-center justify-center bg-red-950/60 rounded-full z-10">
                      <Skull size={24} className="text-red-500 drop-shadow-lg" />
                    </div>
                  )}
                </div>
              </motion.div>
            ))}
          </AnimatePresence>
        </div>


        {/* Global HUD Overlay */}
        <div className="absolute top-24 right-6 w-64 space-y-4 pointer-events-none">
          <div className="bg-slate-900/80 backdrop-blur-xl border border-white/5 rounded-2xl p-4 shadow-2xl">
            <h3 className="text-[10px] font-black uppercase tracking-widest text-slate-500 mb-4 flex items-center gap-2">
              <Trophy size={14} className="text-yellow-500" />
              Bảng xếp hạng HP
            </h3>
            <div className="space-y-3">
              {(Object.values(gameState.players) as Player[])
                .sort((a, b) => b.health - a.health)
                .slice(0, 5)
                .map((p, i) => (
                  <div key={p.uniqueId} className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span className="text-[10px] font-black text-slate-600">#{i+1}</span>
                      <img src={p.profilePictureUrl} className={`w-5 h-5 rounded-full border ${p.team === 'blue' ? 'border-blue-500' : p.team === 'red' ? 'border-red-500' : 'border-white/10'}`} referrerPolicy="no-referrer" />
                      <span className={`text-[10px] font-bold truncate w-24 ${p.team === 'blue' ? 'text-blue-400' : p.team === 'red' ? 'text-red-400' : 'text-white'}`}>{p.nickname}</span>
                    </div>
                    <span className="text-[10px] font-black italic text-green-400">{Math.ceil(p.health)}</span>
                  </div>
                ))}
            </div>
          </div>

          <div className="bg-slate-900/80 backdrop-blur-xl border border-white/5 rounded-2xl p-4 shadow-2xl">
            <h3 className="text-[10px] font-black uppercase tracking-widest text-slate-500 mb-3 flex items-center gap-2">
              <MessageSquare size={14} className="text-blue-500" />
              Hướng dẫn
            </h3>
            <div className="space-y-2 text-[9px] font-bold uppercase tracking-tight text-slate-400">
              <div className="flex justify-between">
                <span>Tham gia:</span>
                <span className="text-white">Comment "{gameState.settings.joinCommand}"</span>
              </div>
              {gameState.settings.isTeamMode && (
                <>
                  <div className="flex justify-between">
                    <span>Chọn phe BLUE:</span>
                    <span className="text-blue-400">Comment "D1"</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Chọn phe RED:</span>
                    <span className="text-red-400">Comment "D2"</span>
                  </div>
                </>
              )}
              <div className="flex justify-between">
                <span>Tấn công:</span>
                <span className="text-red-500">Comment "{gameState.settings.attackCommand}"</span>
              </div>
              <div className="flex justify-between">
                <span>Va chạm:</span>
                <span className="text-red-400">-{gameState.settings.collisionDamage} HP</span>
              </div>
              <div className="flex justify-between">
                <span>Hồi máu:</span>
                <span className="text-pink-500">Thả tim / Tặng quà</span>
              </div>
              {gameState.settings.gameMode === 'survival' && (
                <div className="flex justify-between">
                  <span>Hồi sinh:</span>
                  <span className="text-green-500">Follow / Share / Quà</span>
                </div>
              )}
              {gameState.settings.gameMode === 'versus' && (
                <div className="flex justify-between">
                  <span>Hồi sinh:</span>
                  <span className="text-red-500">Không thể</span>
                </div>
              )}
            </div>
          </div>
        </div>
      </>
    )}
  </main>

      {/* Bottom Ticker */}
      <div className="h-8 bg-slate-950 border-t border-white/5 flex items-center px-4 overflow-hidden">
        <div className="flex items-center gap-8 animate-marquee whitespace-nowrap">
          {(Object.values(gameState.players) as Player[]).slice(-5).map(p => (
            <div key={p.uniqueId} className="flex items-center gap-2 text-[9px] font-bold uppercase tracking-widest text-slate-500">
              <span className={p.team === 'blue' ? 'text-blue-500' : p.team === 'red' ? 'text-red-500' : 'stroke-green-500 text-green-500'}>●</span>
              <span className={p.team === 'blue' ? 'text-blue-400' : p.team === 'red' ? 'text-red-400' : ''}>{p.nickname} vừa tham gia</span>
            </div>
          ))}
          <div className="flex items-center gap-2 text-[9px] font-bold uppercase tracking-widest text-slate-500">
            <span className="text-pink-500">★</span>
            <span>Tặng quà để được hồi máu và hồi sinh ngay lập tức!</span>
          </div>
        </div>
      </div>

      {/* Settings Modal */}
      <AnimatePresence>
        {showSettings && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-6 bg-slate-950/80 backdrop-blur-md">
            <motion.div 
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.9, opacity: 0 }}
              className="bg-slate-900 border border-white/10 rounded-[2rem] shadow-2xl w-full max-w-2xl overflow-hidden flex flex-col max-h-[90vh]"
            >
              <div className="p-8 border-b border-white/5 flex items-center justify-between bg-slate-900/50">
                <div className="flex items-center gap-4">
                  <div className="w-12 h-12 bg-violet-500/20 rounded-xl flex items-center justify-center">
                    <Settings size={24} className="text-violet-500" />
                  </div>
                  <div>
                    <h2 className="text-2xl font-black italic uppercase tracking-tighter text-white">Tùy chỉnh trò chơi</h2>
                    <p className="text-slate-500 text-[10px] font-bold uppercase tracking-widest">Thay đổi các thông số kỹ thuật</p>
                  </div>
                </div>
                <button 
                  onClick={() => setShowSettings(false)}
                  className="p-3 bg-white/5 hover:bg-white/10 rounded-xl transition-all text-slate-400 hover:text-white"
                >
                  <RefreshCw size={20} className="rotate-45" />
                </button>
              </div>

              <div className="flex-1 p-8 overflow-y-auto custom-scrollbar space-y-8">
                {/* Team Mode Section */}
                <section>
                  <h3 className="text-[10px] font-black uppercase tracking-[0.2em] text-slate-500 mb-4 flex items-center gap-2">
                    <Users size={14} className="text-blue-400" />
                    Chế độ tổ đội
                  </h3>
                  <div className="flex items-center justify-between bg-slate-950 border border-white/5 p-4 rounded-xl">
                    <div>
                      <span className="text-xs font-black uppercase italic text-white block">Chia phe Red vs Blue</span>
                      <span className="text-[9px] font-bold text-slate-500 uppercase">Tự động cân bằng số lượng người chơi</span>
                    </div>
                    <button
                      onClick={() => setGameState(prev => ({ ...prev, settings: { ...prev.settings, isTeamMode: !prev.settings.isTeamMode } }))}
                      className={`w-14 h-7 rounded-full transition-all relative ${gameState.settings.isTeamMode ? 'bg-blue-500' : 'bg-slate-800'}`}
                    >
                      <motion.div 
                        animate={{ x: gameState.settings.isTeamMode ? 28 : 4 }}
                        className="absolute top-1 w-5 h-5 bg-white rounded-full shadow-lg"
                      />
                    </button>
                  </div>
                </section>

                {/* Game Mode Section */}
                <section>
                  <h3 className="text-[10px] font-black uppercase tracking-[0.2em] text-slate-500 mb-4 flex items-center gap-2">
                    <Trophy size={14} className="text-pink-500" />
                    Chế độ trò chơi
                  </h3>
                  <div className="grid grid-cols-2 gap-4">
                    <button
                      onClick={() => setGameState(prev => ({ ...prev, settings: { ...prev.settings, gameMode: 'survival' } }))}
                      className={`p-4 rounded-xl border transition-all flex flex-col gap-2 text-left ${
                        gameState.settings.gameMode === 'survival' 
                          ? 'bg-pink-500/10 border-pink-500 text-white' 
                          : 'bg-slate-950 border-white/5 text-slate-500 hover:border-white/20'
                      }`}
                    >
                      <span className="text-xs font-black uppercase italic">Sinh tồn</span>
                      <span className="text-[9px] font-bold opacity-60">Hồi sinh bằng Follow/Share/Quà</span>
                    </button>
                    <button
                      onClick={() => setGameState(prev => ({ ...prev, settings: { ...prev.settings, gameMode: 'versus' } }))}
                      className={`p-4 rounded-xl border transition-all flex flex-col gap-2 text-left ${
                        gameState.settings.gameMode === 'versus' 
                          ? 'bg-violet-500/10 border-violet-500 text-white' 
                          : 'bg-slate-950 border-white/5 text-slate-500 hover:border-white/20'
                      }`}
                    >
                      <span className="text-xs font-black uppercase italic">Đối kháng</span>
                      <span className="text-[9px] font-bold opacity-60">Chết là hết, không thể hồi sinh</span>
                    </button>
                  </div>
                </section>

                {/* Commands Section */}
                <section>
                  <h3 className="text-[10px] font-black uppercase tracking-[0.2em] text-slate-500 mb-4 flex items-center gap-2">
                    <MessageSquare size={14} className="text-blue-500" />
                    Lệnh điều khiển
                  </h3>
                  <div className="grid grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <label className="text-[10px] font-bold uppercase text-slate-400 ml-1">Lệnh tham gia</label>
                      <input 
                        type="text" 
                        value={gameState.settings.joinCommand}
                        onChange={(e) => setGameState(prev => ({ ...prev, settings: { ...prev.settings, joinCommand: e.target.value } }))}
                        className="w-full bg-slate-950 border border-white/5 rounded-xl px-4 py-3 text-sm font-bold focus:border-violet-500 transition-colors outline-none"
                      />
                    </div>
                    <div className="space-y-2">
                      <label className="text-[10px] font-bold uppercase text-slate-400 ml-1">Lệnh tấn công</label>
                      <input 
                        type="text" 
                        value={gameState.settings.attackCommand}
                        onChange={(e) => setGameState(prev => ({ ...prev, settings: { ...prev.settings, attackCommand: e.target.value } }))}
                        className="w-full bg-slate-950 border border-white/5 rounded-xl px-4 py-3 text-sm font-bold focus:border-violet-500 transition-colors outline-none"
                      />
                    </div>
                  </div>
                </section>

                {/* Stats Section */}
                <section>
                  <h3 className="text-[10px] font-black uppercase tracking-[0.2em] text-slate-500 mb-4 flex items-center gap-2">
                    <Zap size={14} className="text-yellow-500" />
                    Thông số HP & Sát thương
                  </h3>
                  <div className="grid grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <label className="text-[10px] font-bold uppercase text-slate-400 ml-1">HP Khởi đầu</label>
                      <input 
                        type="number" 
                        value={gameState.settings.initialHealth}
                        onChange={(e) => setGameState(prev => ({ ...prev, settings: { ...prev.settings, initialHealth: parseInt(e.target.value) || 0 } }))}
                        className="w-full bg-slate-950 border border-white/5 rounded-xl px-4 py-3 text-sm font-bold focus:border-violet-500 transition-colors outline-none"
                      />
                    </div>
                    <div className="space-y-2">
                      <label className="text-[10px] font-bold uppercase text-slate-400 ml-1">Sát thương tấn công</label>
                      <input 
                        type="number" 
                        value={gameState.settings.attackDamage}
                        onChange={(e) => setGameState(prev => ({ ...prev, settings: { ...prev.settings, attackDamage: parseInt(e.target.value) || 0 } }))}
                        className="w-full bg-slate-950 border border-white/5 rounded-xl px-4 py-3 text-sm font-bold focus:border-violet-500 transition-colors outline-none"
                      />
                    </div>
                    <div className="space-y-2">
                      <label className="text-[10px] font-bold uppercase text-slate-400 ml-1">Sát thương va chạm</label>
                      <input 
                        type="number" 
                        value={gameState.settings.collisionDamage}
                        onChange={(e) => setGameState(prev => ({ ...prev, settings: { ...prev.settings, collisionDamage: parseInt(e.target.value) || 0 } }))}
                        className="w-full bg-slate-950 border border-white/5 rounded-xl px-4 py-3 text-sm font-bold focus:border-violet-500 transition-colors outline-none"
                      />
                    </div>
                    <div className="space-y-2">
                      <label className="text-[10px] font-bold uppercase text-slate-400 ml-1">Hồi máu (Thả tim)</label>
                      <input 
                        type="number" 
                        value={gameState.settings.healAmountHeart}
                        onChange={(e) => setGameState(prev => ({ ...prev, settings: { ...prev.settings, healAmountHeart: parseInt(e.target.value) || 0 } }))}
                        className="w-full bg-slate-950 border border-white/5 rounded-xl px-4 py-3 text-sm font-bold focus:border-violet-500 transition-colors outline-none"
                      />
                    </div>
                  </div>
                </section>

                {/* Gameplay Section */}
                <section>
                  <h3 className="text-[10px] font-black uppercase tracking-[0.2em] text-slate-500 mb-4 flex items-center gap-2">
                    <Play size={14} className="text-green-500" />
                    Cân bằng Gameplay
                  </h3>
                  <div className="grid grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <label className="text-[10px] font-bold uppercase text-slate-400 ml-1">Số lượng tối đa</label>
                      <input 
                        type="number" 
                        value={gameState.settings.maxParticipants}
                        onChange={(e) => setGameState(prev => ({ ...prev, settings: { ...prev.settings, maxParticipants: parseInt(e.target.value) || 0 } }))}
                        className="w-full bg-slate-950 border border-white/5 rounded-xl px-4 py-3 text-sm font-bold focus:border-violet-500 transition-colors outline-none"
                      />
                    </div>
                    <div className="space-y-2">
                      <label className="text-[10px] font-bold uppercase text-slate-400 ml-1">Tốc độ di chuyển</label>
                      <input 
                        type="number" 
                        step="0.05"
                        value={gameState.settings.moveSpeed}
                        onChange={(e) => setGameState(prev => ({ ...prev, settings: { ...prev.settings, moveSpeed: parseFloat(e.target.value) || 0 } }))}
                        className="w-full bg-slate-950 border border-white/5 rounded-xl px-4 py-3 text-sm font-bold focus:border-violet-500 transition-colors outline-none"
                      />
                    </div>
                  </div>
                </section>
              </div>

              <div className="p-8 border-t border-white/5 bg-slate-900/50 flex items-center justify-end gap-4">
                <button 
                  onClick={() => setGameState(prev => ({ ...prev, settings: DEFAULT_SETTINGS }))}
                  className="px-6 py-3 bg-white/5 hover:bg-white/10 rounded-xl text-[10px] font-black uppercase tracking-widest text-slate-400 hover:text-white transition-all"
                >
                  Khôi phục mặc định
                </button>
                <button 
                  onClick={() => setShowSettings(false)}
                  className="px-10 py-3 bg-violet-600 hover:bg-violet-500 rounded-xl text-[10px] font-black uppercase tracking-widest text-white shadow-lg shadow-violet-500/20 transition-all"
                >
                  Lưu & Đóng
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      <style dangerouslySetInnerHTML={{ __html: `
        @keyframes marquee {
          0% { transform: translateX(100%); }
          100% { transform: translateX(-100%); }
        }
        .animate-marquee {
          animation: marquee 30s linear infinite;
        }
        .animate-spin-slow {
          animation: spin 8s linear infinite;
        }
        @keyframes spin {
          from { transform: rotate(0deg); }
          to { transform: rotate(360deg); }
        }
        .custom-scrollbar::-webkit-scrollbar {
          width: 6px;
        }
        .custom-scrollbar::-webkit-scrollbar-track {
          background: transparent;
        }
        .custom-scrollbar::-webkit-scrollbar-thumb {
          background: rgba(255, 255, 255, 0.1);
          border-radius: 10px;
        }
        .custom-scrollbar::-webkit-scrollbar-thumb:hover {
          background: rgba(255, 255, 255, 0.2);
        }
      `}} />
    </div>
  );
}
