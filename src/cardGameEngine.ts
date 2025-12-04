// cardGameEngine.ts
// Core logic for your trick-taking "collect the 10s" game.

// --------------------------------------------------
// Types
// --------------------------------------------------

export type Suit = "SPADES" | "HEARTS" | "DIAMONDS" | "CLUBS";

// We map ranks 2..14 where 11=J, 12=Q, 13=K, 14=A
export type Rank = 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14;

export interface Card {
  suit: Suit;
  rank: Rank;
}

export interface Player {
  id: string;         // unique ID (could be user id / socket id)
  seatIndex: number;  // 0..N-1 around the table
  teamId: number;     // 0 or 1
  hand: Card[];       // cards currently visible/usable
}

export interface Team {
  id: number;               // 0 or 1
  playerIds: string[];
  handsWon: number;         // number of tricks won
  tensCollected: Card[];    // collected 10s
}

export interface HandResult {
  handIndex: number;       // 1, 2, 3, ...
  winnerPlayerId: string;
  winnerTeamId: number;
  tensInHand: Card[];      // all 10s that appeared in that hand
}

export type TrumpMode = "CREATED" | "REVEALED";

export interface PlayedCard {
  playerId: string;
  card: Card;
}

export interface GameConfig {
  playerIds: string[];  // in seating order
  trumpMode: TrumpMode;
}

export interface GameState {
  // Core entities
  players: Player[];
  teams: Team[];
  trumpMode: TrumpMode;

  // Deck & cards
  deck: Card[];

  // Trump information
  trumpSuit?: Suit;                // undefined until decided
  trumpDecided: boolean;

  // For REVEALED mode
  hiddenTrumpCard?: Card;
  hiddenTrumpOwnerId?: string;
  hiddenTrumpRevealed: boolean;

  // Turn & trick info
  currentLeaderIndex: number;      // seat index who leads current hand
  currentPlayerIndex: number;      // seat index whose turn it is to play
  currentHandCards: PlayedCard[];  // cards played in current trick (0..players.length)
  leadSuit?: Suit;                 // suit led in current trick

  // Game progress
  handsPlayed: number;
  handHistory: HandResult[];
  isFinished: boolean;

  // Winner (filled at end)
  winningTeamId?: number | null;   // null = exact tie; undefined = game not finished
}

// --------------------------------------------------
// Utility: deck & shuffle
// --------------------------------------------------

const ALL_SUITS: Suit[] = ["SPADES", "HEARTS", "DIAMONDS", "CLUBS"];
const ALL_RANKS: Rank[] = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14];

export function createDeck(): Card[] {
  const deck: Card[] = [];
  for (const suit of ALL_SUITS) {
    for (const rank of ALL_RANKS) {
      deck.push({ suit, rank });
    }
  }
  return deck;
}

export function shuffle<T>(array: T[]): T[] {
  // In-place Fisher-Yates shuffle
  for (let i = array.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = array[i];
    array[i] = array[j];
    array[j] = tmp;
  }
  return array;
}

// --------------------------------------------------
// Setup: teams, dealing, initial state
// --------------------------------------------------

function assignTeams(playerIds: string[]): Team[] {
  const team0Players: string[] = [];
  const team1Players: string[] = [];

  playerIds.forEach((id, index) => {
    if (index % 2 === 0) {
      team0Players.push(id);
    } else {
      team1Players.push(id);
    }
  });

  return [
    { id: 0, playerIds: team0Players, handsWon: 0, tensCollected: [] },
    { id: 1, playerIds: team1Players, handsWon: 0, tensCollected: [] },
  ];
}

function dealCards(deck: Card[], players: Player[]): void {
  const numPlayers = players.length;
  const cardsPerPlayer = deck.length / numPlayers;

  if (!Number.isInteger(cardsPerPlayer)) {
    throw new Error(
      `Cannot deal evenly: deck has ${deck.length} cards for ${numPlayers} players.`
    );
  }

  // All cards to be dealt
  let deckIndex = 0;
  for (let r = 0; r < cardsPerPlayer; r++) {
    for (let p = 0; p < numPlayers; p++) {
      players[p].hand.push(deck[deckIndex++]);
    }
  }
}

function createPlayers(playerIds: string[]): Player[] {
  const players: Player[] = [];
  playerIds.forEach((id, index) => {
    const teamId = index % 2; // alternate players
    players.push({
      id,
      seatIndex: index,
      teamId,
      hand: [],
    });
  });
  return players;
}

// Pick a player for first lead (for now: player 0).
function initialLeader(players: Player[]): number {
  return 0;
}

// --------------------------------------------------
// Game Initialization
// --------------------------------------------------

export function initGame(config: GameConfig): GameState {
  const numPlayers = config.playerIds.length;

  if (numPlayers < 4) {
    throw new Error("Game requires at least 4 players.");
  }
  if (numPlayers % 2 !== 0) {
    throw new Error("Number of players must be even.");
  }
  if (52 % numPlayers !== 0) {
    throw new Error(
      `With a 52-card deck, ${numPlayers} players cannot all receive the same number of cards. For now, use 4 players.`
    );
  }

  const deck = shuffle(createDeck());
  const players = createPlayers(config.playerIds);
  const teams = assignTeams(config.playerIds);

  // Deal cards
  dealCards(deck, players);

  let hiddenTrumpCard: Card | undefined;
  let hiddenTrumpOwnerId: string | undefined;

  // For REVEALED mode, select a random hidden card belonging to a random player.
  if (config.trumpMode === "REVEALED") {
    const randomPlayerIndex = Math.floor(Math.random() * players.length);
    const owner = players[randomPlayerIndex];

    // Pick a random card from owner's hand to hide
    const randomCardIndex = Math.floor(Math.random() * owner.hand.length);
    hiddenTrumpCard = owner.hand[randomCardIndex];
    hiddenTrumpOwnerId = owner.id;

    // Remove it from the visible hand (player still "owns" it conceptually)
    owner.hand.splice(randomCardIndex, 1);
  }

  const leaderIndex = initialLeader(players);

  const state: GameState = {
    players,
    teams,
    trumpMode: config.trumpMode,
    deck,

    trumpSuit: undefined,
    trumpDecided: false,

    hiddenTrumpCard,
    hiddenTrumpOwnerId,
    hiddenTrumpRevealed: false,

    currentLeaderIndex: leaderIndex,
    currentPlayerIndex: leaderIndex,
    currentHandCards: [],
    leadSuit: undefined,

    handsPlayed: 0,
    handHistory: [],
    isFinished: false,
    winningTeamId: undefined,
  };

  return state;
}

// --------------------------------------------------
// Helper lookups
// --------------------------------------------------

function getPlayerById(state: GameState, playerId: string): Player {
  const player = state.players.find((p) => p.id === playerId);
  if (!player) {
    throw new Error(`Player not found: ${playerId}`);
  }
  return player;
}

function getTeamById(state: GameState, teamId: number): Team {
  const team = state.teams.find((t) => t.id === teamId);
  if (!team) {
    throw new Error(`Team not found: ${teamId}`);
  }
  return team;
}

function getTeamOfPlayer(state: GameState, playerId: string): Team {
  const player = getPlayerById(state, playerId);
  return getTeamById(state, player.teamId);
}

function nextSeatIndex(state: GameState, seatIndex: number): number {
  return (seatIndex + 1) % state.players.length;
}

// --------------------------------------------------
// Rule checks
// --------------------------------------------------

function playerHasSuit(player: Player, suit: Suit): boolean {
  return player.hand.some((c) => c.suit === suit);
}

function isTrump(state: GameState, card: Card): boolean {
  return state.trumpDecided && state.trumpSuit === card.suit;
}

// Check if the card obeys:
// - must follow lead suit if possible
// - trump cannot be played if player still has lead suit
export function canPlayCard(
  state: GameState,
  playerId: string,
  card: Card
): boolean {
  if (state.isFinished) return false;

  const currentPlayer = state.players[state.currentPlayerIndex];
  if (currentPlayer.id !== playerId) {
    return false;
  }

  const player = currentPlayer;

  // Check the player actually has this card in hand
  const hasCard =
    player.hand.find(
      (c) => c.suit === card.suit && c.rank === card.rank
    ) !== undefined;

  if (!hasCard) {
    return false;
  }

  // If no lead suit yet (player is leading this trick), any card is OK.
  if (!state.leadSuit) {
    return true;
  }

  const mustFollowSuit = playerHasSuit(player, state.leadSuit);

  if (mustFollowSuit && card.suit !== state.leadSuit) {
    // Player must follow suit; cannot play off-suit or trump
    return false;
  }

  // If player does NOT have lead suit:
  // They *may* play trump (if decided) or any other suit.
  // But rule 6 is already satisfied by the check above.
  return true;
}

// --------------------------------------------------
// Trump decision logic
// --------------------------------------------------

function maybeDecideTrumpOnVoid(
  state: GameState,
  player: Player
): void {
  if (state.trumpDecided) return;
  if (!state.leadSuit) return;

  const hasLeadSuit = playerHasSuit(player, state.leadSuit);
  if (hasLeadSuit) return;

  // This is the first time a player is void in the lead suit, and trump is undecided
  if (state.trumpMode === "CREATED") {
    // In CREATED mode, trump is set by the suit of the card they actually play.
    // But we don't yet know which card they play here; we will set trump
    // inside playCard after the card is chosen.
    // So nothing to do here; playCard will handle it.
    return;
  }

  if (state.trumpMode === "REVEALED") {
    // Reveal the hidden card and set trump to that card's suit
    if (!state.hiddenTrumpCard || !state.hiddenTrumpOwnerId) {
      throw new Error("Revealed trump mode: hidden trump not configured.");
    }
    state.trumpSuit = state.hiddenTrumpCard.suit;
    state.trumpDecided = true;
    state.hiddenTrumpRevealed = true;

    // Give the hidden card back to its owner (if it isn't already in hand)
    const owner = getPlayerById(state, state.hiddenTrumpOwnerId);
    const alreadyInHand = owner.hand.some(
      (c) =>
        c.suit === state.hiddenTrumpCard!.suit &&
        c.rank === state.hiddenTrumpCard!.rank
    );
    if (!alreadyInHand) {
      owner.hand.push(state.hiddenTrumpCard);
    }

    // After reveal, we don't auto-play the hidden card.
    // The player still chooses which card to play (subject to normal rules).
  }
}

// --------------------------------------------------
// Trick resolution
// --------------------------------------------------

function cardBeats(
  state: GameState,
  leadSuit: Suit,
  a: Card,
  b: Card
): boolean {
  const aIsTrump = isTrump(state, a);
  const bIsTrump = isTrump(state, b);

  if (aIsTrump && !bIsTrump) return true;
  if (!aIsTrump && bIsTrump) return false;

  if (!aIsTrump && !bIsTrump) {
    // Compare only if same suit as lead
    const aIsLead = a.suit === leadSuit;
    const bIsLead = b.suit === leadSuit;

    if (aIsLead && !bIsLead) return true;
    if (!aIsLead && bIsLead) return false;

    if (!aIsLead && !bIsLead) {
      // Neither follows lead nor trump; they can't beat each other logically.
      // We'll treat as equal; return false
      return false;
    }

    // Both same suit (lead suit), compare rank
    return a.rank > b.rank;
  }

  // Both are trump suit, compare rank
  return a.rank > b.rank;
}

function collectTensForTeam(
  team: Team,
  cards: Card[]
): void {
  const tens = cards.filter((c) => c.rank === 10);
  team.tensCollected.push(...tens);
}

function resolveTrick(state: GameState): void {
  if (!state.leadSuit) {
    throw new Error("Cannot resolve trick: leadSuit not set.");
  }
  if (state.currentHandCards.length !== state.players.length) {
    throw new Error("Cannot resolve trick: not all players have played.");
  }

  const leadSuit = state.leadSuit;
  let winning = state.currentHandCards[0];

  for (let i = 1; i < state.currentHandCards.length; i++) {
    const challenger = state.currentHandCards[i];
    if (
      cardBeats(state, leadSuit, challenger.card, winning.card)
    ) {
      winning = challenger;
    }
  }

  // Update team stats: handsWon, tensCollected
  const winnerPlayerId = winning.playerId;
  const winnerTeam = getTeamOfPlayer(state, winnerPlayerId);
  winnerTeam.handsWon++;

  const allCards = state.currentHandCards.map((pc) => pc.card);
  const tensInHand = allCards.filter((c) => c.rank === 10);

  collectTensForTeam(winnerTeam, allCards);

  // Save history for this hand
  const handIndex = state.handsPlayed + 1; // next hand number
  state.handHistory.push({
    handIndex,
    winnerPlayerId,
    winnerTeamId: winnerTeam.id,
    tensInHand,
  });


  // Prepare for next trick
  const winner = getPlayerById(state, winnerPlayerId);
  state.currentLeaderIndex = winner.seatIndex;
  state.currentPlayerIndex = winner.seatIndex;
  state.currentHandCards = [];
  state.leadSuit = undefined;
  state.handsPlayed++;

  // Check if game is finished (all cards played)
  const allCardsGone = state.players.every((p) => p.hand.length === 0);
  if (allCardsGone) {
    state.isFinished = true;
    determineGameWinner(state);
  }
}

// --------------------------------------------------
// Game winner determination
// --------------------------------------------------

function determineGameWinner(state: GameState): void {
  const team0 = getTeamById(state, 0);
  const team1 = getTeamById(state, 1);

  const tens0 = team0.tensCollected.length;
  const tens1 = team1.tensCollected.length;

  if (tens0 > tens1) {
    state.winningTeamId = 0;
    return;
  }
  if (tens1 > tens0) {
    state.winningTeamId = 1;
    return;
  }

  // Tie in 10s -> use handsWon
  if (team0.handsWon > team1.handsWon) {
    state.winningTeamId = 0;
    return;
  }
  if (team1.handsWon > team0.handsWon) {
    state.winningTeamId = 1;
    return;
  }

  // Exact tie
  state.winningTeamId = null;
}

// --------------------------------------------------
// Main action: playCard
// --------------------------------------------------

export function playCard(
  state: GameState,
  playerId: string,
  card: Card
): void {
  if (state.isFinished) {
    throw new Error("Game is already finished.");
  }

  // Check turn order & card validity
  if (!canPlayCard(state, playerId, card)) {
    throw new Error("Invalid move: cannot play this card now.");
  }

  const player = getPlayerById(state, playerId);

  // If this is NOT the leader but trump is not yet decided,
  // check if they are void in lead suit; that may trigger trump logic.
  if (state.leadSuit) {
    maybeDecideTrumpOnVoid(state, player);

    // In CREATED mode, if they are void and trump not yet decided,
    // the suit of the card they *actually play* becomes trump.
    const hasLeadSuit = playerHasSuit(player, state.leadSuit);
    if (
      state.trumpMode === "CREATED" &&
      !state.trumpDecided &&
      !hasLeadSuit
    ) {
      // The card they are about to play sets trump
      state.trumpSuit = card.suit;
      state.trumpDecided = true;
    }
  }

  // Remove card from player's hand
  const indexInHand = player.hand.findIndex(
    (c) => c.suit === card.suit && c.rank === card.rank
  );
  if (indexInHand === -1) {
    throw new Error("Card not found in player's hand.");
  }
  player.hand.splice(indexInHand, 1);

  // If no lead suit yet, this card sets leadSuit for the trick
  if (!state.leadSuit) {
    state.leadSuit = card.suit;
  }

  // Record the played card
  state.currentHandCards.push({ playerId, card });

  // If trick complete, resolve it; else move to next player
  if (state.currentHandCards.length === state.players.length) {
    resolveTrick(state);
  } else {
    state.currentPlayerIndex = nextSeatIndex(
      state,
      state.currentPlayerIndex
    );
  }
}

// --------------------------------------------------
// Debug helpers (optional)
// --------------------------------------------------

export function rankToString(rank: Rank): string {
  if (rank <= 10) return String(rank);
  if (rank === 11) return "J";
  if (rank === 12) return "Q";
  if (rank === 13) return "K";
  if (rank === 14) return "A";
  return String(rank);
}

export function cardToString(card: Card): string {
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
