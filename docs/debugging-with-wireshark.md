# Debugging the live connection with Wireshark

The quiz runs on one WebSocket per phone. When a phone "stops updating", the browser's DevTools
show the messages, but not the layers underneath them: the HTTP upgrade, TCP retransmissions, who
sent the close frame and with which code. Wireshark shows all of that. This guide walks through
four exercises:

1. Capture the local dev server, where traffic is plain `ws://` on localhost.
2. Read the WebSocket upgrade handshake and the frames.
3. Decrypt the `wss://` traffic to staging with `SSLKEYLOGFILE`.
4. Diagnose the API Gateway idle-timeout disconnect, and see how the heartbeat prevents it.

> Start with DevTools (Network → the `ws` request → **Messages**). It answers "did the message
> arrive?" in seconds. Use Wireshark when you need to know _why_ a connection closed or stalled.

## Setup

- Install [Wireshark](https://www.wireshark.org/download.html). On Windows, tick **Npcap** in the
  installer, with **"Support loopback traffic capture"**. That adds the adapter you need for
  localhost traffic: "Adapter for loopback traffic capture" (shown as `\Device\NPF_Loopback`).
- Run the app locally (see the README):

  ```powershell
  npm run db:up
  ```

  ```powershell
  npm run dev:backend
  ```

  ```powershell
  npm run dev:frontend
  ```

  The local API listens on `http://localhost:3001`. The WebSocket is at `ws://localhost:3001/ws`,
  and the Vite site is at `http://localhost:5173`.

## 1. Capturing local traffic

1. In Wireshark, start a capture on the loopback adapter with the **capture** filter
   `tcp port 3001`. A capture filter decides what gets recorded; a display filter only hides
   things.
2. Open `http://localhost:5173/host`, unlock with `local-dev-passphrase`, and start a game. On a
   second browser (or a private window) join it as a player.
3. Useful **display** filters:

| Filter                                        | Shows                                                     |
| --------------------------------------------- | --------------------------------------------------------- |
| `http`                                        | REST calls (`/quizzes`, `/games/join`) and the WS upgrade |
| `http.upgrade` or `http.response.code == 101` | Just the handshake: request and "101 Switching Protocols" |
| `websocket`                                   | Every WebSocket frame                                     |
| `websocket.opcode == 1`                       | Text frames (our JSON messages)                           |
| `websocket.opcode == 8`                       | Close frames; the details pane shows the status code      |
| `websocket && frame contains "ping"`          | Heartbeat pings (the reply is `{"type":"pong"}`)          |
| `tcp.analysis.retransmission`                 | Packets TCP had to send again: the network is losing them |
| `tcp.flags.reset == 1`                        | Connections torn down abruptly rather than closed         |

Right-click a frame and choose **Follow → TCP Stream** to read one connection from start to end.

## 2. Reading the upgrade and the frames

A WebSocket starts life as an ordinary HTTP/1.1 request:

```http
GET /ws?role=player&gameId=...&playerId=...&token=... HTTP/1.1
Host: localhost:3001
Upgrade: websocket
Connection: Upgrade
Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==
Sec-WebSocket-Version: 13
```

```http
HTTP/1.1 101 Switching Protocols
Upgrade: websocket
Connection: Upgrade
Sec-WebSocket-Accept: s3pPLMBiTxaQ9kYGzzhZRbK+xOo=
```

Things to notice:

- **The credentials are in the query string.** Browsers can't set headers on a WebSocket, so the
  player token travels in the URL. On localhost you can read it in the capture. In production it
  is inside TLS, but URLs can end up in logs. That is one reason the token is a random 256-bit
  value of which only the SHA-256 hash is stored (see `apps/backend/src/security.ts`).
- **A refused handshake is a normal HTTP response.** If `$connect` rejects the token, the local
  server answers `401` (or `404` for an unknown game) instead of `101`, just like API Gateway. The browser then reports
  only a generic error and close code 1006, so the status code is visible in Wireshark but not to
  the page.
- **`Sec-WebSocket-Accept`** is a hash of the client's key. It proves the server speaks WebSocket;
  it is not authentication.

After the `101`, the same TCP connection carries **frames**. Expand one under "WebSocket":

- `Fin`, `Opcode`: 1 is text, 8 is close, 9 and 10 are the protocol-level ping and pong.
- `Mask: True` on every client-to-server frame. Browsers XOR their payload with a random 4-byte
  key so that badly behaved proxies can't be tricked into caching it. Wireshark unmasks it and
  shows the result as "Line-based text data" (our JSON).
- `Payload length`: API Gateway limits a frame to 32 KB and a message to 128 KB. A full game
  state is a few KB.

Our `{"type":"ping"}` is an **application** message in a text frame (opcode 1), not a
protocol ping (opcode 9). That is deliberate: browsers give JavaScript no way to send protocol
pings, and API Gateway passes text frames to the `$default` Lambda, which replies `pong`.

## 3. Decrypting `wss://` to staging with `SSLKEYLOGFILE`

Staging traffic is TLS, so Wireshark shows only "Application Data". Browsers will write the TLS
session secrets to a file if the `SSLKEYLOGFILE` environment variable is set, and Wireshark can
use that file to decrypt the capture.

> **The key log decrypts everything that browser sends while it is set: banking, email, anything.**
> Use a throwaway browser profile as below, delete the file afterwards, and never commit it or
> share it.

1. Start a separate Chrome with its own profile and the variable set for that process only:

   ```powershell
   $env:SSLKEYLOGFILE = "$env:TEMP\xmas-keys.log"; & "C:\Program Files\Google\Chrome\Application\chrome.exe" --user-data-dir="$env:TEMP\xmas-chrome" --disable-quic
   ```

   `--disable-quic` keeps the page on TCP. Over HTTP/3 (QUIC, UDP) the filters above don't apply.
   The WebSocket is HTTP/1.1 either way.

2. In Wireshark: **Edit → Preferences → Protocols → TLS → (Pre)-Master-Secret log filename**, and
   point it at the same file.
3. Capture on your real network adapter (Wi-Fi or Ethernet) with the capture filter
   `tcp port 443`. Then open the staging site and join a game.
4. Display filter `websocket`. The frames now decode exactly as they did locally. To find the API
   Gateway connection, filter
   `tls.handshake.extensions_server_name contains "execute-api"`.

Clean up when you're done:

```powershell
Remove-Item "$env:TEMP\xmas-keys.log", "$env:TEMP\xmas-chrome" -Recurse -Force
```

## 4. Diagnosing the idle-timeout disconnect

**The symptom.** Before the heartbeat, a player who answered and then waited through a long
round, without touching the phone, could find their screen stuck. The countdown never appeared
for the next question, and a refresh fixed it.

**The cause.** API Gateway's WebSocket quotas include a 10-minute **idle connection timeout** and a
2-hour **maximum connection duration**, and neither can be raised. The AWS quota table does not
say which traffic counts as activity. The local server assumes that only messages _from the
client_ reset the timer, which is the conservative reading. The heartbeat makes the question
moot, because the client sends.

### Reproduce it locally

The local server copies the timeout, and `WS_IDLE_TIMEOUT_MS` shortens it. The heartbeat pings
every 60 seconds, so a 30-second timeout reproduces the old behaviour:

```powershell
$env:WS_IDLE_TIMEOUT_MS = "30000"; npm run dev:backend
```

Capture as in exercise 1, join a game as a player, and leave it alone. In Wireshark,
`websocket.opcode == 8 || http.upgrade` shows the cycle:

1. About 30 s after the last client frame, a **close frame from port 3001** (the server) with
   status `1001 Going away`. The backend log says `WS idle timeout`.
2. The browser's close frame echoes it, then the TCP `FIN`s.
3. Half a second later (the first backoff step, with jitter), a **new `GET /ws` upgrade**, then
   `{"type":"sync"}` and a full `game.state`. That's the reconnect logic in
   `apps/frontend/src/live/connection.ts` recovering.

The direction of the close frame is the clue. If the **server** closes a connection that has been
quiet for exactly the idle timeout, the cause is idleness, not the network.

Now restart with a timeout longer than the heartbeat:

```powershell
$env:WS_IDLE_TIMEOUT_MS = "90000"; npm run dev:backend
```

The capture now shows a `{"type":"ping"}` text frame every 60 s, answered by `{"type":"pong"}`,
and no close frames: the connection stays up indefinitely.

On staging the same pattern appears after 10 minutes, decrypted as in exercise 3. AWS doesn't
document which close code API Gateway sends at the timeout, so read it from the capture rather
than assuming it.

### The other failure: a half-open socket

A phone that moves from Wi-Fi to 4G keeps a socket that _looks_ open. No `close` event fires,
because the packets that would announce the closure have nowhere to go. In Wireshark (capturing on
the phone's side, or on a laptop where you switch Wi-Fi off for 30 seconds and back on) you see:

- The client's `ping` frame followed by `tcp.analysis.retransmission` entries, and no ACK.
- After 10 s with no reply, the client gives up on that socket (it sends a close with code
  `4000 Heartbeat timeout` that never arrives) and opens a new connection: a new TCP handshake,
  a new `GET /ws` upgrade, then `sync`.

Without the heartbeat, that phone would sit on a dead socket until the operating system's TCP
timeout, which can take many minutes.

## How the heartbeat works

`ReconnectingConnection` in `apps/frontend/src/live/connection.ts`:

- While a socket is open, it sends `{"type":"ping"}` every **60 s** (`HEARTBEAT_INTERVAL_MS`). That
  is well inside the 10-minute idle timeout, even when a background tab's timers are throttled.
- After each ping it waits **10 s** (`HEARTBEAT_TIMEOUT_MS`) for **any** server message. Any
  message is proof of life, not only `pong`. If nothing arrives, it abandons the socket, ignores
  that socket's late `close` event, and reconnects with the shortest backoff.
- When the page becomes visible again (a phone unlocked), it pings straight away instead of
  waiting for the next interval. A socket that slept through a network change is replaced within
  10 s of the player looking at the screen.
- Every reconnect sends `sync`, so the player sees the current question whatever they missed.

The backend already answered `ping` with `pong` (`liveService.ts`). Each ping costs one Lambda
invocation, one DynamoDB read and two WebSocket messages. For 15 phones over a three-hour
evening that is about 2,700 pings, an estimated fraction of a cent.

The 2-hour connection limit is not something a heartbeat can prevent. When API Gateway closes
the connection at two hours, the normal reconnect-and-`sync` path handles it.
