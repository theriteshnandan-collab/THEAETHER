const DB_NAME = "aether-sentinel";
const STORE_NAME = "hud-state";
const STATE_KEY = "phase-1";

const nodesEl = document.getElementById("nodes");
const readinessEl = document.getElementById("readiness");
const replicationEl = document.getElementById("replication");
const notesEl = document.getElementById("notes");
const saveButton = document.getElementById("saveButton");
const saveStatusEl = document.getElementById("saveStatus");
const stateVersionEl = document.getElementById("stateVersion");
const uptimeEl = document.getElementById("uptime");
const handshakeButton = document.getElementById("handshakeButton");
const handshakeLog = document.getElementById("handshakeLog");
const handshakeStatus = document.getElementById("handshakeStatus");
const connectRemoteButton = document.getElementById("connectRemoteButton");
const sendPingButton = document.getElementById("sendPingButton");
const signalUrlEl = document.getElementById("signalUrl");
const roomIdEl = document.getElementById("roomId");
const roleEl = document.getElementById("role");
const remoteLog = document.getElementById("remoteLog");
const remoteStatus = document.getElementById("remoteStatus");

let stateVersion = 0;
const sessionStart = Date.now();
let initialized = false;
let uptimeIntervalId;
let telemetryIntervalId;
let signalingSocket;
let remoteConnection;
let remoteDataChannel;

function openDb() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function readState(db) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readonly");
    const store = tx.objectStore(STORE_NAME);
    const request = store.get(STATE_KEY);

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function writeState(db, state) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    const store = tx.objectStore(STORE_NAME);
    const request = store.put(state, STATE_KEY);

    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });
}

function randomizeTelemetry() {
  const nodes = 30 + Math.floor(Math.random() * 40);
  const readiness = 82 + Math.floor(Math.random() * 16);
  const replication = (2.5 + Math.random() * 1.8).toFixed(1);

  nodesEl.textContent = String(nodes);
  readinessEl.textContent = `${readiness}%`;
  replicationEl.textContent = `${replication}x`;
}

function setUptime() {
  const elapsed = Math.floor((Date.now() - sessionStart) / 1000);
  const hh = String(Math.floor(elapsed / 3600)).padStart(2, "0");
  const mm = String(Math.floor((elapsed % 3600) / 60)).padStart(2, "0");
  const ss = String(elapsed % 60).padStart(2, "0");
  uptimeEl.textContent = `UPTIME ${hh}:${mm}:${ss}`;
}

function bumpStateVersion() {
  stateVersion += 1;
  stateVersionEl.textContent = `STATE REV ${stateVersion}`;
}

function startTimers() {
  if (uptimeIntervalId || telemetryIntervalId) {
    return;
  }

  setUptime();
  randomizeTelemetry();
  uptimeIntervalId = window.setInterval(setUptime, 1000);
  telemetryIntervalId = window.setInterval(randomizeTelemetry, 5000);
}

function stopTimers() {
  if (uptimeIntervalId) {
    window.clearInterval(uptimeIntervalId);
    uptimeIntervalId = undefined;
  }

  if (telemetryIntervalId) {
    window.clearInterval(telemetryIntervalId);
    telemetryIntervalId = undefined;
  }
}

function setStatus(message, isError = false) {
  saveStatusEl.textContent = message;
  saveStatusEl.classList.toggle("error", isError);
}

function logHandshake(message) {
  handshakeLog.textContent = `${new Date().toLocaleTimeString()}  ${message}\n${handshakeLog.textContent}`;
}

function logRemote(message) {
  remoteLog.textContent = `${new Date().toLocaleTimeString()}  ${message}\n${remoteLog.textContent}`;
}

async function runLocalHandshakeProbe() {
  if (!window.RTCPeerConnection) {
    throw new Error("WebRTC is not available in this browser runtime.");
  }

  const a = new RTCPeerConnection();
  const b = new RTCPeerConnection();
  const channel = a.createDataChannel("probe");

  const teardown = () => {
    channel.close();
    a.close();
    b.close();
  };

  a.onicecandidate = (event) => {
    if (event.candidate) {
      b.addIceCandidate(event.candidate).catch(() => {});
    }
  };

  b.onicecandidate = (event) => {
    if (event.candidate) {
      a.addIceCandidate(event.candidate).catch(() => {});
    }
  };

  const dataChannelReady = new Promise((resolve) => {
    b.ondatachannel = (event) => {
      event.channel.onmessage = (msgEvent) => resolve(msgEvent.data);
    };
  });

  const offer = await a.createOffer();
  await a.setLocalDescription(offer);
  await b.setRemoteDescription(offer);

  const answer = await b.createAnswer();
  await b.setLocalDescription(answer);
  await a.setRemoteDescription(answer);

  await new Promise((resolve, reject) => {
    const timeoutId = window.setTimeout(() => reject(new Error("Data channel open timed out.")), 5000);
    channel.onopen = () => {
      window.clearTimeout(timeoutId);
      resolve();
    };
  });

  const probePayload = `probe-${Date.now()}`;
  channel.send(probePayload);
  const echoed = await dataChannelReady;

  if (echoed !== probePayload) {
    teardown();
    throw new Error("Handshake payload verification failed.");
  }

  teardown();
}

function setRemoteChannel(channel, role) {
  remoteDataChannel = channel;

  remoteDataChannel.onopen = () => {
    remoteStatus.textContent = "REMOTE CONNECTED";
    sendPingButton.disabled = false;
    logRemote(`Data channel open as ${role}.`);
  };

  remoteDataChannel.onclose = () => {
    remoteStatus.textContent = "REMOTE CLOSED";
    sendPingButton.disabled = true;
    logRemote("Data channel closed.");
  };

  remoteDataChannel.onmessage = (event) => {
    logRemote(`Message received: ${event.data}`);
  };
}

function closeRemoteSession() {
  if (remoteDataChannel) {
    remoteDataChannel.close();
    remoteDataChannel = undefined;
  }

  if (remoteConnection) {
    remoteConnection.close();
    remoteConnection = undefined;
  }

  if (signalingSocket) {
    signalingSocket.close();
    signalingSocket = undefined;
  }

  remoteStatus.textContent = "REMOTE OFFLINE";
  sendPingButton.disabled = true;
}

function sendSignal(payload) {
  if (!signalingSocket || signalingSocket.readyState !== WebSocket.OPEN) {
    return;
  }

  signalingSocket.send(JSON.stringify(payload));
}

async function connectRemoteSession() {
  if (!window.RTCPeerConnection) {
    throw new Error("WebRTC is not available in this browser runtime.");
  }

  closeRemoteSession();
  const role = roleEl.value;
  const room = roomIdEl.value.trim() || "alpha";
  const signalingUrl = signalUrlEl.value.trim();

  if (!signalingUrl) {
    throw new Error("Signal URL is required.");
  }

  remoteStatus.textContent = "REMOTE CONNECTING";
  logRemote(`Connecting to ${signalingUrl} room=${room} role=${role}.`);

  remoteConnection = new RTCPeerConnection({
    iceServers: [{ urls: ["stun:stun.l.google.com:19302"] }],
  });

  remoteConnection.onicecandidate = (event) => {
    if (event.candidate) {
      sendSignal({ type: "candidate", candidate: event.candidate, room });
    }
  };

  remoteConnection.onconnectionstatechange = () => {
    logRemote(`Peer state: ${remoteConnection.connectionState}`);
  };

  if (role === "host") {
    const channel = remoteConnection.createDataChannel("mesh-sync");
    setRemoteChannel(channel, role);
  } else {
    remoteConnection.ondatachannel = (event) => {
      setRemoteChannel(event.channel, role);
    };
  }

  signalingSocket = new WebSocket(signalingUrl);

  signalingSocket.addEventListener("open", async () => {
    logRemote("Signal socket open.");
    sendSignal({ type: "join", room, role });

    if (role === "host") {
      const offer = await remoteConnection.createOffer();
      await remoteConnection.setLocalDescription(offer);
      sendSignal({ type: "offer", sdp: offer, room });
      logRemote("Offer published to signaling relay.");
    }
  });

  signalingSocket.addEventListener("message", async (event) => {
    const message = JSON.parse(event.data);

    if (message.type === "offer" && role === "join") {
      await remoteConnection.setRemoteDescription(message.sdp);
      const answer = await remoteConnection.createAnswer();
      await remoteConnection.setLocalDescription(answer);
      sendSignal({ type: "answer", sdp: answer, room });
      logRemote("Offer received; answer returned.");
    }

    if (message.type === "answer" && role === "host") {
      await remoteConnection.setRemoteDescription(message.sdp);
      logRemote("Answer received and applied.");
    }

    if (message.type === "candidate") {
      try {
        await remoteConnection.addIceCandidate(message.candidate);
      } catch {
        logRemote("Candidate add skipped due to race condition.");
      }
    }
  });

  signalingSocket.addEventListener("close", () => {
    logRemote("Signal socket closed.");
  });

  signalingSocket.addEventListener("error", () => {
    remoteStatus.textContent = "REMOTE ERROR";
    logRemote("Signal socket error.");
  });
}

async function init() {
  if (initialized) {
    return;
  }

  initialized = true;
  startTimers();

  window.addEventListener("beforeunload", () => {
    stopTimers();
    closeRemoteSession();
  });

  const db = await openDb();
  const existing = await readState(db);

  if (existing) {
    notesEl.value = existing.notes;
    stateVersion = existing.version;
    stateVersionEl.textContent = `STATE REV ${stateVersion}`;
    setStatus(`Recovered local revision from ${new Date(existing.updatedAt).toLocaleString()}.`);
  }

  saveButton.addEventListener("click", async () => {
    saveButton.disabled = true;
    const nextVersion = stateVersion + 1;
    const payload = {
      notes: notesEl.value,
      version: nextVersion,
      updatedAt: Date.now(),
    };

    try {
      await writeState(db, payload);
      bumpStateVersion();
      setStatus(`IndexedDB commit complete at ${new Date(payload.updatedAt).toLocaleTimeString()}.`);
    } catch (error) {
      setStatus(
        `Commit failed (${error.message}). Free browser storage space and retry.`,
        true,
      );
    } finally {
      saveButton.disabled = false;
    }
  });

  handshakeButton.addEventListener("click", async () => {
    handshakeButton.disabled = true;
    handshakeStatus.textContent = "HANDSHAKE RUNNING";

    try {
      logHandshake("Starting local WebRTC self-test.");
      await runLocalHandshakeProbe();
      handshakeStatus.textContent = "HANDSHAKE READY";
      logHandshake("Handshake probe completed successfully.");
    } catch (error) {
      handshakeStatus.textContent = "HANDSHAKE ERROR";
      logHandshake(`Handshake probe failed: ${error.message}`);
    } finally {
      handshakeButton.disabled = false;
    }
  });

  connectRemoteButton.addEventListener("click", async () => {
    connectRemoteButton.disabled = true;

    try {
      await connectRemoteSession();
    } catch (error) {
      remoteStatus.textContent = "REMOTE ERROR";
      logRemote(`Remote session failed: ${error.message}`);
    } finally {
      connectRemoteButton.disabled = false;
    }
  });

  sendPingButton.addEventListener("click", () => {
    if (!remoteDataChannel || remoteDataChannel.readyState !== "open") {
      return;
    }

    const payload = `mesh-ping:${Date.now()}`;
    remoteDataChannel.send(payload);
    logRemote(`Message sent: ${payload}`);
  });
}

init().catch((error) => {
  setStatus(`Storage initialization failed: ${error.message}`, true);
});
