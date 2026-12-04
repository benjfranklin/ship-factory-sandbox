# Party Quiz

A multiplayer quiz for people in the same room: one person hosts on a big
screen, everyone else plays on their phone. This is a small standalone app,
separate from the rest of the repository. Part 1 covers live play; the quiz
editor with JSON import/export and saved results with CSV download are
tracked as separate issues.

```sh
cd quiz
npm install
npm start          # PORT=4000 npm start to change the port
npm test
```

`npm start` prints the host URL and the address phones should use on the
local network. Open the host page, pick a quiz and show the room code and QR
code; players scan it, enter a nickname and play.

## Quiz files

Quizzes are JSON files in `quizzes/` (invalid ones are skipped with a
warning). See `quizzes/sample.json`:

```json
{
  "title": "My quiz",
  "questions": [
    { "type": "choice", "text": "…", "options": ["a", "b"], "correct": 0, "image": "https://…", "timeLimit": 20 },
    { "type": "truefalse", "text": "…", "correct": 1 }
  ]
}
```

`choice` has 2 to 4 options; `truefalse` options are fixed (True, False);
`timeLimit` is 5 to 120 seconds (default 20); `image` is optional.

## Layout

- `server/engine.js` pure game rules (no I/O, injected clock)
- `server/rooms.js` rooms, timers and the WebSocket message protocol
- `server/quiz.js` quiz validation and loading
- `server/index.js` HTTP, QR code and WebSocket server
- `public/` host and player pages (plain text rendering only)
