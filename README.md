# AETHER — Phase 1 Sentinel HUD

This repository contains the initial **Phase 1 "Sentinel" mission control HUD** for AETHER.

## What is included

- A high-contrast monochrome + cyan-glow visual system inspired by the Sentinel aesthetic.
- A minimal mission-control dashboard with mesh telemetry cards.
- Local persistence using **IndexedDB** for mission state and operator notes.
- Browser-native prototype (single-page) with no framework/runtime dependencies.
- **Phase 2 starter**: local WebRTC self-test + relay-backed host/join handshake flow.

## Run locally

Install relay dependency:

```bash
npm install
```

Start signaling relay (terminal 1):

```bash
npm run signal
```

Start static client (terminal 2):

```bash
python3 -m http.server 4173
```

Open two browser tabs at `http://localhost:4173`.
- Tab A: Role = `host`
- Tab B: Role = `join`
- Same Room ID in both tabs
- Click **Connect Peer Session** in both tabs

## Completion snapshot

- ✅ **Phase 1 core**: HUD shell + local persistence + accessibility/error-handling hardening.
- ✅ **Phase 2 commit A**: Relay-backed host/join offer-answer-ICE exchange + WebRTC data channel ping.
- ⏭️ **Next (Phase 2 commit B)**: Add CRDT document sync and convergence telemetry.

## Tight execution plan (next commit)

1. **Commit B — Shared mesh state demo**
   - Add a distributed counter document (Yjs/CRDT) over data channels.
   - Surface convergence/latency indicators in the Sentinel HUD.
