# Super Tic-Tac-Toe

Tic-tac-toe for 2 to 8 players, with lots of ways to play. Play together on your own phones, tablets and computers, or pass one device around.

Play at **https://dlswimmer.github.io/super-ttt/** once GitHub Pages is turned on (see below).

## Game modes

| Mode | How it plays |
| --- | --- |
| ⭕ Classic | Three in a row. Auto makes the board bigger when more people play. |
| 👻 Fading | You only keep your newest marks (3 on a normal board). Placing another fades your oldest one away. |
| 🗺️ Big board | Gomoku-style: big boards, longer lines. Can start small and grow (🌱 Expanding). |
| 🔲 Ultimate | Small boards inside a big one. Where you play sends the next player to that board. 4×4 of 4×4 for 3–4 players. |
| ⬇️ Gravity | Pick a column; your mark drops to the bottom. |
| 🙃 Misère | Don't make a line! With 3+ players, making one knocks you out. |
| 🃏 Wild | Place X or O, your choice. Whoever finishes a line wins. |
| 🍩 Wraparound | Lines run off one edge and back on the other. |
| 🪆 Cover | Small, medium and large pieces. Bigger ones cover smaller ones, even someone else's. |
| ✂️ Capture | Sandwich two of someone's marks to take them off. Five in a row or five captures wins. |
| ➖ Treblecross | One long row, everyone plays X. First to make XXX wins. |
| ☠️ Notakto | Everyone plays X on 1–3 boards. Whoever kills the last board loses (or is out, with 3+). |
| 🧊 3D | A 4×4×4 (or 3×3×3) cube. You place on the flat layers, and a see-through 3D cube beside them shows the board (shown from a fixed angle where no cell hides another, 🧊 hides it). Lines can run down through the layers. |
| ⚖️ Order & Chaos | 6×6, both sides place X or O. Order wants exactly five in a row, Chaos wants a full board without one. |
| 🔢 Numerical | Odd numbers against even numbers. Finish a line that adds up to 15. |
| 🌀 Quantum | Every move is a spooky mark in two squares. When the marks make a loop, it settles into real marks. |

Order & Chaos and Numerical are two-sided, so 3 or more players play them as two teams. Most grid modes can be mixed with **twists** from the others (Gravity plus Misère, Wild on a donut board…).

### Options

- **Winning:** first line wins, or 🏅 Points: play until the board is full and score a point per line.
- **Power-ups** (bigger boards): ⏩ Double, 💣 Bomb, 🔄 Swap, 🪨 Rock, 🛡️ Shield, 🚫 Skip. Everyone starts with one of each, and ⚡ squares give more.
- **Warnings:** a red ring shows where someone could win next turn, so everyone can help block. Helps keep 3+ player games fair.
- **Two marks a turn** (the very first turn is one): with lots of players, single marks get blocked forever. Auto turns this on for 3+ sides on long-line boards and 4+ on Classic.
- **Rocks and board shapes**, **teams** (2 to 4), and a **turn timer**.

## Ways to play

- **Start a game (each on your own device).** One person taps *Start a game* and gets a 4-letter room code, a link and a QR code. Everyone else scans the code, opens the link, or types the code and taps *Join*. The host picks the mode and options and taps *Start*.
- **Play on this one device.** Pass a phone or tablet around.
- **Computer players** (🤖 Easy, Medium or Hard) can fill any seat.

## How online play works

Same as [Squares](https://github.com/dlswimmer/multiplayer-squares): there is no server of ours and no accounts. The host's device holds the game and checks every move. Other devices connect straight to it over WebRTC using [PeerJS](https://peerjs.com/); the free public PeerJS server only introduces the devices to each other. Dropped players reconnect on their own, and a host who reloads can go back to their game.

## Deploying to GitHub Pages

`.github/workflows/pages.yml` runs the tests and publishes the game on every push to `main`. In the repository's **Settings → Pages**, **Source** must be set to *GitHub Actions*.

## Developing

Plain HTML, CSS and JavaScript with no build step.

```sh
npm start          # serves the folder at http://localhost:8000
npm test           # runs the rules tests (Node 18+)
```

`node tools/simulate.mjs 40 classic big` plays bot-vs-bot games and prints how often each seat wins and how many games are draws. It's how the Auto board sizes for 3+ players were picked. Pass options as JSON in `OPTS`, e.g. `OPTS='{"perTurn":1}'`.

Open `http://localhost:8000/?net=local` in several tabs to try online play without WebRTC.

Files:

- `js/core.js` — players, turns, teams, results (shared by every mode)
- `js/modes/` — the rules for each mode. Every mode has the same shape: `newGame`, `applyMove`, `legalMoves`, `layout` (what to draw), `choices` (X/O, piece size, power-ups), `target` and `buildMove` (what a tap means)
- `js/ai.js` — computer players, for any mode
- `js/board.js` — drawing the board, tapping, pinch-zoom and panning
- `js/net.js` — connections between devices
- `js/app.js` — screens, lobby and turns
- `vendor/` — PeerJS 1.5.4 and qrcode-generator 1.4.4 (both MIT licensed)
