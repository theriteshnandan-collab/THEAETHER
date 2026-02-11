const http = require("node:http");
const { WebSocketServer } = require("ws");

const port = Number(process.env.SIGNAL_PORT || 8787);
const server = http.createServer();
const wss = new WebSocketServer({ server });

const rooms = new Map();

function getRoomClients(roomId) {
  if (!rooms.has(roomId)) {
    rooms.set(roomId, new Set());
  }

  return rooms.get(roomId);
}

wss.on("connection", (socket) => {
  let currentRoom;

  socket.on("message", (raw) => {
    let message;

    try {
      message = JSON.parse(raw.toString());
    } catch {
      return;
    }

    if (message.type === "join") {
      currentRoom = message.room;
      getRoomClients(currentRoom).add(socket);
      return;
    }

    if (!currentRoom) {
      return;
    }

    for (const peer of getRoomClients(currentRoom)) {
      if (peer !== socket && peer.readyState === peer.OPEN) {
        peer.send(JSON.stringify(message));
      }
    }
  });

  socket.on("close", () => {
    if (!currentRoom) {
      return;
    }

    const clients = getRoomClients(currentRoom);
    clients.delete(socket);
    if (clients.size === 0) {
      rooms.delete(currentRoom);
    }
  });
});

server.listen(port, () => {
  console.log(`AETHER signaling relay active on ws://localhost:${port}`);
});
