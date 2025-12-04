// --- Types (client-side copies) ---

type Suit = "SPADES" | "HEARTS" | "DIAMONDS" | "CLUBS";

type Rank =
  | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9
  | 10 | 11 | 12 | 13 | 14;

interface Card {
  suit: Suit;
  rank: Rank;
}

interface PlayerState {
  id: string;
  seatIndex: number;
  teamId: number;
  hand: Card[];
}

interface TeamState {
  id: number;
  playerIds: string[];
  handsWon: number;
  tensCollected: Card[];
}

interface PlayedCard {
  playerId: string;
  card: Card;
}

interface HandResult {
  handIndex: number;
  winnerPlayerId: string;
  winnerTeamId: number;
  tensInHand: Card[];
}

interface GameState {
  players: PlayerState[];
  teams: TeamState[];
  trumpMode: "CREATED" | "REVEALED";
  deck: Card[];
  trumpSuit?: Suit;
  trumpDecided: boolean;
  hiddenTrumpCard?: Card;
  hiddenTrumpOwnerId?: string;
  hiddenTrumpRevealed: boolean;
  currentLeaderIndex: number;
  currentPlayerIndex: number;
  currentHandCards: PlayedCard[];
  leadSuit?: Suit;
  handsPlayed: number;
  handHistory: HandResult[];
  isFinished: boolean;
  winningTeamId?: number | null;
}

function $(id: string): HTMLElement {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Element #${id} not found`);
  return el;
}

// rank / card display
function rankToString(rank: Rank): string {
  if (rank <= 10) return String(rank);
  if (rank === 11) return "J";
  if (rank === 12) return "Q";
  if (rank === 13) return "K";
  if (rank === 14) return "A";
  return String(rank);
}

function cardToString(card: Card): string {
  const suitSymbol =
    card.suit === "SPADES"
      ? "♠"
      : card.suit === "HEARTS"
      ? "♥"
      : card.suit === "DIAMONDS"
      ? "♦"
      : "♣";
  return `${rankToString(card.rank)}${suitSymbol}`;
}

function cardImageName(card: Card): string {
  // suit letter: C, D, H, S
  const suitLetter =
    card.suit === "CLUBS"
      ? "C"
      : card.suit === "DIAMONDS"
      ? "D"
      : card.suit === "HEARTS"
      ? "H"
      : "S";

  // rank: 2..10, J, Q, K, A
  let rankStr: string;
  if (card.rank >= 2 && card.rank <= 10) {
    rankStr = String(card.rank);
  } else if (card.rank === 11) {
    rankStr = "J";
  } else if (card.rank === 12) {
    rankStr = "Q";
  } else if (card.rank === 13) {
    rankStr = "K";
  } else {
    rankStr = "A";
  }

  return `${rankStr}${suitLetter}.png`;
}

function getCardImageUrl(card: Card): string {
  return `assets/cards/${cardImageName(card)}`;
}

// ---- Multiplayer client state ----

let socket: WebSocket | null = null;
let state: GameState | null = null;
let myPlayerId: string | null = null;
let roomCode: string | null = null;
let playersMeta: { playerId: string; name: string }[] = [];

// pending action after connection opens
let pendingAction:
  | { type: "create"; name: string }
  | { type: "join"; name: string; roomCode: string }
  | null = null;

function setupLobby() {
  const createBtn = $("createBtn") as HTMLButtonElement;
  const joinBtn = $("joinBtn") as HTMLButtonElement;

  createBtn.onclick = () => {
    const nameInput = $("nameInput") as HTMLInputElement;
    const name = nameInput.value.trim() || "Player";

    pendingAction = { type: "create", name };
    connect();
  };

  joinBtn.onclick = () => {
    const nameInput = $("nameInput") as HTMLInputElement;
    const roomInput = $("roomInput") as HTMLInputElement;

    const name = nameInput.value.trim() || "Player";
    const code = roomInput.value.trim().toUpperCase();

    if (!code) {
      setLobbyStatus("Enter a room code to join.");
      return;
    }

    pendingAction = { type: "join", name, roomCode: code };
    connect();
  };
}

function setLobbyStatus(text: string) {
  const lobbyStatus = $("lobbyStatus");
  lobbyStatus.textContent = text;
}

function showGameArea() {
  $("lobby").classList.add("hidden");
  $("gameArea").classList.remove("hidden");
}

function showLobbyOnly(msg?: string) {
  $("lobby").classList.remove("hidden");
  $("gameArea").classList.add("hidden");
  if (msg) setLobbyStatus(msg);
}

// ---- WebSocket connection ----

function connect() {
  if (socket && socket.readyState === WebSocket.OPEN) {
    // already connected
    sendPendingAction();
    return;
  }

  const protocol = location.protocol === "https:" ? "wss" : "ws";
  const wsUrl = `${protocol}://${location.host}`;
  socket = new WebSocket(wsUrl);

  socket.onopen = () => {
    sendPendingAction();
  };

  socket.onmessage = (event) => {
    const msg = JSON.parse(event.data);

    if (msg.type === "roomCreated" || msg.type === "roomJoined") {
      roomCode = msg.roomCode;
      myPlayerId = msg.yourPlayerId;
      setLobbyStatus(
        `Room ${roomCode}. You are ${myPlayerId}. Waiting for others...`
      );
    }

    if (msg.type === "waitingForPlayers") {
      roomCode = msg.roomCode;
      const names = msg.players
        .map((p: any) => `${p.playerId} (${p.name})`)
        .join(", ");
      setLobbyStatus(
        `Room ${roomCode} – waiting for players: ${names} (${msg.players.length}/4)`
      );
    }

    if (msg.type === "gameState") {
      state = msg.state as GameState;
      roomCode = msg.roomCode;
      myPlayerId = msg.yourPlayerId;
      playersMeta = msg.players;
      showGameArea();
      render();
    }

    if (msg.type === "error") {
      alert(msg.message);
      showLobbyOnly(msg.message);
    }
  };

  socket.onclose = () => {
    socket = null;
    state = null;
    myPlayerId = null;
    roomCode = null;
    playersMeta = [];
    showLobbyOnly("Disconnected from server.");
  };
}

function sendPendingAction() {
  if (!socket || socket.readyState !== WebSocket.OPEN || !pendingAction) return;

  if (pendingAction.type === "create") {
    socket.send(
      JSON.stringify({
        type: "createRoom",
        name: pendingAction.name,
      })
    );
  } else if (pendingAction.type === "join") {
    socket.send(
      JSON.stringify({
        type: "joinRoom",
        name: pendingAction.name,
        roomCode: pendingAction.roomCode,
      })
    );
  }

  pendingAction = null;
}

// ---- Render game ----

function render() {
  const statusEl = $("status");
  const handEl = $("hand");
  const trickEl = $("trick");
  const historyEl = $("history");
  const topSlot = $("player-top");
  const bottomSlot = $("player-bottom");
  const leftSlot = $("player-left");
  const rightSlot = $("player-right");

  handEl.innerHTML = "";
  trickEl.innerHTML = "";
  historyEl.innerHTML = "";
  topSlot.innerHTML = "";
  bottomSlot.innerHTML = "";
  leftSlot.innerHTML = "";
  rightSlot.innerHTML = "";

  if (!state || !myPlayerId) {
    statusEl.innerHTML = "Waiting for game state...";
    return;
  }

  let statusText = "";

  statusText += roomCode
    ? `<strong>Room:</strong> ${roomCode}<br/>`
    : "";

  const team0 = state.teams[0];
  const team1 = state.teams[1];

  statusText += `<strong>Team 0</strong> – Tens: ${team0.tensCollected.length}, Hands: ${team0.handsWon}<br/>`;
  statusText += `<strong>Team 1</strong> – Tens: ${team1.tensCollected.length}, Hands: ${team1.handsWon}<br/><br/>`;

  const currentPlayer = state.players[state.currentPlayerIndex];
  const currentMeta = playersMeta.find(
    (p) => p.playerId === currentPlayer.id
  );
  const currentName = currentMeta ? currentMeta.name : currentPlayer.id;

  if (state.isFinished) {
    const winner =
      state.winningTeamId === null
        ? "It's an exact tie!"
        : `Team ${state.winningTeamId} wins!`;

    statusText += `Game finished.<br/>${winner}<br/>Total hands: ${state.handsPlayed}<br/>`;
  } else {
    statusText += `Current player: ${currentPlayer.id} (${currentName})<br/>`;
    statusText += `Trump: ${
      state.trumpDecided ? state.trumpSuit : "Not decided"
    }<br/>`;
    statusText += `Hands played so far: ${state.handsPlayed}<br/>`;
  }

  statusEl.innerHTML = statusText;

  // --- Hand history ---
  state.handHistory.forEach((h) => {
    const li = document.createElement("li");

    const tensText =
      h.tensInHand.length === 0
        ? "no 10s"
        : h.tensInHand.map((c) => cardToString(c)).join(", ");

    const winnerMeta = playersMeta.find(
      (p) => p.playerId === h.winnerPlayerId
    );
    const winnerName = winnerMeta ? winnerMeta.name : h.winnerPlayerId;

    li.textContent = `Hand ${h.handIndex}: Team ${h.winnerTeamId} (${winnerName}) won – ${tensText}`;
    historyEl.appendChild(li);
  });

  // --- Current trick in center ---
  state.currentHandCards.forEach((pc) => {
    const div = document.createElement("div");
    const meta = playersMeta.find(
      (p) => p.playerId === pc.playerId
    );
    const name = meta ? meta.name : pc.playerId;
    div.textContent = `${name}: ${cardToString(pc.card)}`;
    trickEl.appendChild(div);
  });

  // --- Player seats around the table ---

  const me = state.players.find((p) => p.id === myPlayerId);
  if (!me) return;

  const mySeatIndex = me.seatIndex;
  const isGameOngoing = !state.isFinished;

  state.players.forEach((player) => {
    const relative =
      (player.seatIndex - mySeatIndex + 4) % 4; // 0: bottom, 1: left, 2: top, 3: right
    let slot: HTMLElement;
    if (relative === 0) slot = bottomSlot;
    else if (relative === 1) slot = leftSlot;
    else if (relative === 2) slot = topSlot;
    else slot = rightSlot;

    const meta = playersMeta.find(
      (p) => p.playerId === player.id
    );
    const name = meta ? meta.name : player.id;

    const panel = document.createElement("div");
    panel.className = "player-panel";
    if (player.id === myPlayerId) panel.classList.add("self");
    if (
      isGameOngoing &&
      state.currentPlayerIndex === player.seatIndex
    ) {
      panel.classList.add("current-turn");
    }

    const nameEl = document.createElement("div");
    nameEl.className = "player-name";
    nameEl.textContent = `${name} (${player.id}) – Team ${player.teamId}`;
    panel.appendChild(nameEl);

    const cardsRow = document.createElement("div");
    cardsRow.className = "player-cards-row";

    if (player.id === myPlayerId) {
      const label = document.createElement("div");
      label.className = "card-count-label";
      label.textContent = `${player.hand.length} card${
        player.hand.length === 1 ? "" : "s"
      } in hand`;
      cardsRow.appendChild(label);
    } else {
      for (let i = 0; i < player.hand.length; i++) {
        const back = document.createElement("div");
        back.className = "card-back";
        cardsRow.appendChild(back);
      }
    }

    panel.appendChild(cardsRow);
    slot.appendChild(panel);
  });

  // --- Your actual clickable hand (bottom panel) ---
    // --- Your actual clickable hand (bottom panel) ---
  if (state.isFinished) return;

  me.hand.forEach((card) => {
    const btn = document.createElement("button");
    btn.className = "card-button";
    btn.title = cardToString(card); // tooltip with text like "10♥"

    const face = document.createElement("div");
    face.className = "card-front";
    face.style.backgroundImage = `url("${getCardImageUrl(card)}")`;

    btn.onclick = () => {
      if (!socket || socket.readyState !== WebSocket.OPEN) return;
      if (!roomCode || !myPlayerId) return;

      socket.send(
        JSON.stringify({
          type: "playCard",
          roomCode,
          playerId: myPlayerId,
          card,
        })
      );
    };

    btn.appendChild(face);
    handEl.appendChild(btn);
  });
}

// Init
setupLobby();
showLobbyOnly();
