# Voice & Video Scaling Plan (P2P Mesh → LiveKit Cloud SFU)

## Current Setup (Fastest Route)
Right now, Outlier uses a **WebRTC P2P Mesh** in [`client/src/voice.ts`](client/src/voice.ts), with signaling relayed through Socket.IO in [`server/src/index.ts`](server/src/index.ts).

What we fixed to stabilize 4–10 player rooms without adding an SFU server:
1. **Everyone is on a call with everyone:** every pair in the room is connected from the moment they're both in it, whether they talk or not. Mic, speaker, distance, ghosts and the radios only change what's sent and how loud it plays, so two players can no longer disagree about whether they should be connected.
2. **No handshake after the first:** each call opens one audio and one video channel up front; turning the mic or meeting webcam on or off only swaps the track (`replaceTrack`). Glare is still handled the polite-peer way (`makingOffer` / `ignoreOffer`, lower player ID is polite) for anything unexpected.
3. **Broken calls mend themselves:** each call has an id (`sid`) both ends tag their signals with. A call that fails, isn't connected within 15 s, or stays disconnected for 6 s is hung up on both ends (`bye`) and the lower ID calls again; a fresh offer replaces a stale call instead of being turned down; the higher ID rings the lower one if it hasn't been called for 5 s.
4. **Debugging:** `voice()` in the browser console lists each call, its state, its route (`relay` means it goes through TURN) and how much audio has arrived.
5. **Optional TURN relay:** Supports `VITE_TURN_URL`, `VITE_TURN_USER`, and `VITE_TURN_PASS` environment variables so players behind strict/symmetric NATs or mobile hotspots can connect.

---

## When to Switch to LiveKit Cloud (SFU)
The P2P mesh runs fine on a 1 GB RAM EC2 (since media doesn't touch the Node server), **until**:
- Players frequently use **meeting webcams** in 7–10 player rooms (every player uploads `N - 1` video streams, saturating weak uplinks and starving audio).
- Even with TURN, players experience high CPU/bandwidth or dropped audio in full 10-player lobbies.

If this happens in production, we will migrate [`client/src/voice.ts`](client/src/voice.ts) to **LiveKit Cloud**:

### Migration Plan
1. **LiveKit Cloud Project:** Create a free-tier project (50 GB/month, built-in TURN, 0 RAM/CPU used on our EC2).
2. **Server Token Endpoint (`server/src/index.ts`):**
   - Add `livekit-server-sdk` on the server.
   - Add `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET` to server env.
   - When a player joins a room, emit or return a short-lived LiveKit JWT scoped to `room.code` and `player.id`.
3. **Client SFU Room (`client/src/voice.ts`):**
   - Replace `RTCPeerConnection` mesh (`peers` map + `signal` relay) with `livekit-client` (`Room`).
   - Keep the exact same game-facing API (`toggleVoice`, `toggleSpeaker`, `toggleCam`, `updateVoice`, `getLocalVideo`, `getRemoteVideo`, `ensureRadioMic`):
     - **Single upload:** Publish 1 local audio track (and 1 low-res video track during meetings).
     - **Proximity / Radio / Dead-zone:** Control `remoteTrackPublication.setSubscribed(...)` or `audioElement.volume` / WebAudio `radioBus` per participant based on `RoomState` (distance, suit, Jungle radio `tx` / `deaf`, meeting alive/ghost rules).
4. **Cleanup:** Remove the `signal` Socket.IO relay and TURN env vars once LiveKit Cloud is live.
