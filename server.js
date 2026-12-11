const WebSocket = require("ws");
const http = require("http");
const fs = require("fs");
const path = require("path");

const PORT = process.env.PORT || 3001;
const ROOT = __dirname;

// ---------- Constantes de mesa (iguales que en game.js) ----------
const TABLE = {
  width: 3.4,
  length: 5.6,
  playerZ: 2.25,
  botZ: -2.25,
  ballRadius: 0.075,
  netHeight: 0.38,
};

function generateCode() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code = "";
  for (let i = 0; i < 6; i += 1) code += chars[Math.floor(Math.random() * chars.length)];
  return code;
}

const rooms = new Map(); // code -> room

function newState() {
  return {
    scores: { left: 0, right: 0 },
    state: "waiting", // waiting | serve | playing | point
    rally: 0,
    ball: { x: 0, y: 0.5, z: 0, vx: 0, vy: 0, vz: 0 },
    leftPaddle: { x: 0, y: 0.72, vx: 0, vy: 0 },
    rightPaddle: { x: 0, y: 0.72, vx: 0, vy: 0 },
    lastHitter: null,
    validBounce: false,
    currentRally: 0,
    serveSide: "left",
    pointTimer: 0,
    heatLevel: 0,
    heatStreak: 0,
  };
}

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
};

function serveStatic(req, res) {
  if (req.url === "/health" || req.url === "/healthz") {
    res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("ok");
    return;
  }

  let pathname;
  try {
    pathname = decodeURIComponent(new URL(req.url, "http://localhost").pathname);
  } catch (e) {
    res.writeHead(400);
    res.end("Bad request");
    return;
  }
  if (pathname === "/") pathname = "/index.html";

  const filePath = path.join(ROOT, pathname);
  // Evita salir de la carpeta del proyecto.
  if (filePath !== path.join(ROOT, "index.html") && !filePath.startsWith(ROOT + path.sep)) {
    res.writeHead(403);
    res.end("Forbidden");
    return;
  }

  fs.stat(filePath, (err, stat) => {
    if (err || !stat.isFile()) {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("No encontrado");
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, {
      "Content-Type": MIME[ext] || "application/octet-stream",
      "Cache-Control": ext === ".html" ? "no-cache" : "public, max-age=3600",
    });
    fs.createReadStream(filePath).pipe(res);
  });
}

const server = http.createServer(serveStatic);
const wss = new WebSocket.Server({ server });
server.listen(PORT, () => {
  console.log(`Servidor en http://localhost:${PORT} (cliente + WebSocket en la misma URL)`);
});

wss.on("connection", (ws) => {
  ws.id = Math.random().toString(36).slice(2, 9);
  ws.room = null;
  ws.side = null; // "left" | "right"
  ws.lastInput = 0;

  ws.on("message", (raw) => {
    let msg;
    try {
      msg = JSON.parse(raw);
    } catch (e) {
      return;
    }

    try {
      if (msg.type === "create") {
        let code;
        do {
          code = generateCode();
        } while (rooms.has(code));
        const room = {
          players: [ws, null],
          state: newState(),
          inputs: [[], []],
        };
        rooms.set(code, room);
        ws.room = code;
        ws.side = "left";
        ws.send(JSON.stringify({ type: "created", code, side: "left", state: room.state.state }));
      } else if (msg.type === "join") {
        const room = rooms.get(msg.code);
        if (!room || room.players[1]) {
          ws.send(JSON.stringify({ type: "error", message: "Sala inexistente o llena" }));
          return;
        }
        room.players[1] = ws;
        ws.room = msg.code;
        ws.side = "right";
        ws.send(JSON.stringify({ type: "joined", code: msg.code, side: "right", state: room.state.state }));
        if (room.players[0] && room.players[0].readyState === WebSocket.OPEN) {
          room.players[0].send(JSON.stringify({ type: "opponent_joined" }));
        }
        const s = room.state;
        s.state = "playing";
        s.serveSide = "left";
        s.lastHitter = "left";
        s.validBounce = false;
        s.currentRally = 1;
        s.rally = 1;
        launchBall(s, s.leftPaddle);
        broadcastState(room);
      } else if (msg.type === "input" && ws.room) {
        const room = rooms.get(ws.room);
        if (!room) return;
        const idx = ws.side === "left" ? 0 : 1;
        room.inputs[idx].push({ ...msg, receivedAt: Date.now() });
        ws.lastInput = Date.now();
      }
    } catch (err) {
      console.error("Error procesando mensaje:", err && err.message);
    }
  });

  ws.on("close", () => {
    if (!ws.room) return;
    const code = ws.room;
    const room = rooms.get(code);
    ws.room = null;
    if (!room) return;
    const otherIdx = ws.side === "left" ? 1 : 0;
    const other = room.players[otherIdx];
    if (other) {
      other.room = null;
      if (other.readyState === WebSocket.OPEN) {
        other.send(JSON.stringify({ type: "opponent_left" }));
      }
    }
    rooms.delete(code);
  });
});

// ---------- Bucle del servidor (60 Hz) ----------
function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function random(min, max) {
  return min + Math.random() * (max - min);
}

function updateRoom(room, dt) {
  const s = room.state;
  const inputs = room.inputs;
  room.inputs = [[], []]; // limpiar buffer

  // Aplicar inputs a las palas (movimiento directo, autoridad del servidor)
  for (let side = 0; side < 2; side += 1) {
    const pad = side === 0 ? s.leftPaddle : s.rightPaddle;
    let targetX = pad.x;
    let targetY = pad.y;
    let action = null;

    for (const inp of inputs[side]) {
      if (inp.targetX !== undefined) targetX = clamp(inp.targetX, -1.48, 1.48);
      if (inp.targetY !== undefined) targetY = clamp(inp.targetY, 0.26, 1.5);
      if (inp.action) action = inp.action;
    }

    const response = 18;
    pad.x = pad.x + (targetX - pad.x) * Math.min(1, response * dt);
    pad.y = pad.y + (targetY - pad.y) * Math.min(1, response * dt);
    pad.vx = (targetX - pad.x) / dt;
    pad.vy = (targetY - pad.y) / dt;

    // Guardar la última acción pendiente para el lado (serve/swing)
    if (action) {
      if (side === 0) s.pendingLeftAction = action;
      else s.pendingRightAction = action;
    }
  }

  // Máquina de estados simplificada
  if (s.state === "waiting") {
    // Esperando a que ambos pulses "listo" (input action "ready").
    if (s.pendingLeftAction === "ready" && s.pendingRightAction === "ready") {
      s.state = "playing";
      s.serveSide = "left";
      s.pendingLeftAction = null;
      s.pendingRightAction = null;
      s.lastHitter = "left";
      s.validBounce = false;
      s.currentRally = 1;
      s.rally = 1;
      const pad = s.leftPaddle;
      launchBall(s, pad);
    }
    return;
  }

  if (s.state === "playing") {
    // Física de bola simplificada
    const b = s.ball;
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    b.z += b.vz * dt;
    b.vy -= 9.8 * dt * 0.6; // gravedad reducida

    // Colisión con pala izquierda (z = playerZ)
    if (
      b.z >= TABLE.playerZ - TABLE.ballRadius * 2 &&
      b.z <= TABLE.playerZ &&
      Math.abs(b.x - s.leftPaddle.x) < 0.45 &&
      Math.abs(b.y - s.leftPaddle.y) < 0.45 &&
      b.vz > 0
    ) {
      b.z = TABLE.playerZ - TABLE.ballRadius * 2;
      b.vz = -Math.abs(b.vz) * 1.1;
      b.vx += (b.x - s.leftPaddle.x) * 0.6 + (s.leftPaddle.vx * 0.4);
      b.vy += Math.abs(b.vz) * 0.35;
      s.lastHitter = "left";
      s.validBounce = true;
    }

    // Colisión con pala derecha (z = botZ)
    if (
      b.z <= TABLE.botZ + TABLE.ballRadius * 2 &&
      b.z >= TABLE.botZ &&
      Math.abs(b.x - s.rightPaddle.x) < 0.45 &&
      Math.abs(b.y - s.rightPaddle.y) < 0.45 &&
      b.vz < 0
    ) {
      b.z = TABLE.botZ + TABLE.ballRadius * 2;
      b.vz = Math.abs(b.vz) * 1.1;
      b.vx += (b.x - s.rightPaddle.x) * 0.6 + (s.rightPaddle.vx * 0.4);
      b.vy += Math.abs(b.vz) * 0.35;
      s.lastHitter = "right";
      s.validBounce = true;
    }

    // Red
    if (b.z * (b.z - b.vz * dt) <= 0 && Math.abs(b.z) < 0.05) {
      const netY = b.y;
      if (netY < TABLE.netHeight) {
        // tocó la red: punto para el contrario
        endPoint(s, s.lastHitter === "left" ? "right" : "left", "La bola tocó la red");
        return;
      }
    }

    // Rebote en suelo (jugador izquierdo recibe, z positivo hacia la cámara)
    if (b.y <= TABLE.ballRadius) {
      b.y = TABLE.ballRadius;
      b.vy = Math.abs(b.vy) * 0.5;
      // Determinar en qué lado botó
      if (b.z > 0 && s.lastHitter === "right") {
        // botó en campo izquierdo y no lo devolvió -> punto derecha
        endPoint(s, "right", "El rebote cayó en tu campo");
        return;
      }
      if (b.z < 0 && s.lastHitter === "left") {
        endPoint(s, "left", "La bola no cruzó la red");
        return;
      }
    }

    // Fuera de límites
    if (
      Math.abs(b.x) > TABLE.width / 2 + 0.8 ||
      Math.abs(b.z) > TABLE.length / 2 + 1.0 ||
      b.y < -1.0
    ) {
      const winner = b.z > 0 ? "right" : "left";
      endPoint(s, winner, "Bola fuera");
      return;
    }
  }

  if (s.state === "point") {
    // Reanudar automáticamente tras una pausa breve, alternando el saque.
    s.pointTimer = (s.pointTimer || 0) + dt;
    if (s.pointTimer >= 1.6) {
      s.pointTimer = 0;
      s.serveSide = s.serveSide === "left" ? "right" : "left";
      s.state = "playing";
      s.lastHitter = s.serveSide;
      s.validBounce = false;
      s.currentRally = 1;
      s.rally = 1;
      launchBall(s, s.serveSide === "left" ? s.leftPaddle : s.rightPaddle);
    }
  }
}

function startServe(s) {
  s.ball.vx = 0;
  s.ball.vy = 0;
  s.ball.vz = 0;
  s.ball.x = 0;
  s.ball.y = 0.5;
  s.ball.z = 0;
}

function attachBallToPaddle(s, side) {
  const pad = side === "left" ? s.leftPaddle : s.rightPaddle;
  const sign = side === "left" ? 1 : -1;
  s.ball.x = pad.x + 0.16;
  s.ball.y = pad.y + 0.24;
  s.ball.z = side === "left" ? TABLE.playerZ - 0.32 : TABLE.botZ + 0.32;
}

function launchBall(s, pad) {
  // La bola sale hacia el lado contrario al que saca.
  const sign = s.serveSide === "left" ? -1 : 1;
  s.ball.vx = random(-0.65, 0.65);
  s.ball.vy = random(0.8, 0.9);
  s.ball.vz = sign * random(1.7, 2.2);
}

function endPoint(s, winner, reason) {
  if (winner === "left") s.scores.left += 1;
  else s.scores.right += 1;
  s.state = "point";
  s.pointTimer = 0;
  s.lastHitter = null;
  s.validBounce = false;
  s.currentRally = 0;
  s.rally = 0;
  // El servidor guarda el motivo para enviarlo si se quiere (opcional)
}

function broadcastState(room) {
  const payload = {
    type: "state",
    seq: (room.seq || 0) + 1,
    state: room.state.state,
    serveSide: room.state.serveSide,
    scores: room.state.scores,
    rally: room.state.rally,
    ball: room.state.ball,
    leftPaddle: room.state.leftPaddle,
    rightPaddle: room.state.rightPaddle,
  };
  room.seq = payload.seq;
  const str = JSON.stringify(payload);
  for (const p of room.players) {
    if (p && p.readyState === WebSocket.OPEN) {
      try {
        p.send(str);
      } catch (err) {
        // Socket caído a mitad de envío: se limpia en su handler de close.
      }
    }
  }
}

setInterval(() => {
  const dt = 1 / 60;
  for (const [code, room] of rooms) {
    if (!room.players[0] || !room.players[1]) continue;
    try {
      updateRoom(room, dt);
      broadcastState(room);
    } catch (err) {
      console.error("Error en sala " + code + ":", err && err.message);
    }
  }
}, 1000 / 60);
