// server.mjs
import express from "express";
import { createServer } from "http";
import { WebSocketServer } from "ws";

import {
  initGame,
  playCard,
  canPlayCard,
} from "./dist/cardGameEngine.js";

// ----- Simple room + player storage -----

const rooms = new Map(); // roomCode -> room

const PLAYER_IDS = ["P1", "P2", "P3", "P4"];

function createRoomCode() {
  const letters = "ABCDEFGHJKLMNPQRSTUVWXYZ";
  let code = "";
  for (let i = 0; i < 4; i++) {
    code += letters[Math.floor(Math.random() * letters.length)];
  }
  return code;
}

function broadcastState(room) {
  if (!room.gameState) return;

  room.players.forEach((p) => {
    const msg = {
      type: "gameState",
      state: room.gameState,
      roomCode: room.code,
      yourPlayerId: p.playerId,
      players: room.players.map((pl) => ({
        playerId: pl.playerId,
        name: pl.name,
      })),
    };
    p.ws.send(JSON.stringify(msg));
  });
}

function broadcastWaiting(room) {
  const msg = {
    type: "waitingForPlayers",
    roomCode: room.code,
    players: room.players.map((p) => ({
      playerId: p.playerId,
      name: p.name,
    })),
  };
  room.players.forEach((p) => p.ws.send(JSON.stringify(msg)));
}

function startGame(room) {
  const playerIds = room.players.map((p) => p.playerId); // ["P1","P2","P3","P4"]
  room.gameState = initGame({
    playerIds,
    trumpMode: "CREATED", // you can later allow REVEALED mode too
  });
  room.started = true;
  broadcastState(room);
}

// ----- Express + WebSocket setup -----

const app = express();

// Serve static files (index.html, dist, etc.) from project root
app.use(express.static("."));

const httpServer = createServer(app);
const wss = new WebSocketServer({ server: httpServer });

wss.on("connection", (ws) => {
  let currentRoomCode = null;
  let playerId = null;
  let playerName = null;

  ws.on("message", (data) => {
    let msg;
    try {
      msg = JSON.parse(data.toString());
    } catch {
      return;
    }

    if (msg.type === "createRoom") {
      playerName = msg.name || "Player";

      const code = createRoomCode();
      const room = {
        code,
        players: [],
        gameState: null,
        started: false,
      };
      rooms.set(code, room);

      playerId = PLAYER_IDS[0];
      currentRoomCode = code;

      room.players.push({ ws, name: playerName, playerId });

      ws.send(
        JSON.stringify({
          type: "roomCreated",
          roomCode: code,
          yourPlayerId: playerId,
        })
      );

      broadcastWaiting(room);
    }

    if (msg.type === "joinRoom") {
      playerName = msg.name || "Player";
      const code = (msg.roomCode || "").toUpperCase();
      const room = rooms.get(code);

      if (!room) {
        ws.send(
          JSON.stringify({
            type: "error",
            message: `Room ${code} does not exist.`,
          })
        );
        return;
      }
      if (room.started) {
        ws.send(
          JSON.stringify({
            type: "error",
            message: `Room ${code} has already started.`,
          })
        );
        return;
      }
      if (room.players.length >= 4) {
        ws.send(
          JSON.stringify({
            type: "error",
            message: `Room ${code} is full.`,
          })
        );
        return;
      }

      const idx = room.players.length;
      playerId = PLAYER_IDS[idx];
      currentRoomCode = code;

      room.players.push({ ws, name: playerName, playerId });

      ws.send(
        JSON.stringify({
          type: "roomJoined",
          roomCode: code,
          yourPlayerId: playerId,
        })
      );

      broadcastWaiting(room);

      if (room.players.length === 4) {
        startGame(room);
      }
    }

    if (msg.type === "playCard") {
      const code = msg.roomCode;
      const room = rooms.get(code);
      if (!room || !room.gameState) return;

      // Only allow the real owner of this playerId to play
      const player = room.players.find((p) => p.playerId === msg.playerId);
      if (!player || player.ws !== ws) return;

      const card = msg.card;
      if (!canPlayCard(room.gameState, msg.playerId, card)) {
        ws.send(
          JSON.stringify({
            type: "error",
            message: "Invalid move.",
          })
        );
        return;
      }

      // Update game state on server
      playCard(room.gameState, msg.playerId, card);

      // Broadcast new state
      broadcastState(room);
    }
  });

  ws.on("close", () => {
    if (!currentRoomCode) return;
    const room = rooms.get(currentRoomCode);
    if (!room) return;

    room.players = room.players.filter((p) => p.ws !== ws);

    // If room empty, delete it
    if (room.players.length === 0) {
      rooms.delete(currentRoomCode);
      return;
    }

    // If game not started, broadcast waiting list
    if (!room.started) {
      broadcastWaiting(room);
    } else {
      // Game started and someone left: simple handling
      room.players.forEach((p) =>
        p.ws.send(
          JSON.stringify({
            type: "error",
            message: "A player disconnected. Game over.",
          })
        )
      );
      rooms.delete(currentRoomCode);
    }
  });
});

const PORT = 3000;
httpServer.listen(PORT, () => {
  console.log(`Server running at http://localhost:${PORT}`);
});
