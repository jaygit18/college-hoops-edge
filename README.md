# College Hoops Edge

![College Hoops Edge preview](./assets/preview.svg)

College Hoops Edge is a resume-ready static web app for ranking college basketball betting markets and building cross-game parlay ideas. It runs entirely in the browser for the public demo, so it can be safely hosted on GitHub Pages without API keys or a backend server.

Live demo: https://jaygit18.github.io/college-hoops-edge/

## Highlights

- Ranks college basketball markets by model probability, implied probability, edge, expected value, confidence, and payout.
- Builds cross-game parlays from the top straight bets to avoid unmodeled same-game correlation.
- Includes conservative, balanced, and aggressive risk profiles.
- Lets users filter by league, game, team, search term, hit-rate floor, EV floor, and stake size.
- Supports pasted custom JSON slates for experimentation.
- Includes an offline board assistant that answers target-odds, payout, safest-pick, and team-specific questions from the current board.

## Why This Is Portfolio Safe

The original local prototype supported live odds and an OpenAI-backed assistant through a local proxy. This public version intentionally removes backend-dependent features from the deployed UI:

- No OpenAI API key prompt.
- No live odds API key prompt.
- No public HTTP API.
- No server-side secrets.
- Sample data and custom JSON only.

## Tech Stack

- HTML
- CSS
- Vanilla JavaScript modules
- GitHub Pages

The scoring engine is intentionally framework-free so the core ranking and parlay logic is easy to inspect.

## Run Locally

```bash
python3 -m http.server 4175
```

Then open:

```text
http://127.0.0.1:4175/
```

If you have Node available, you can also run a syntax check:

```bash
node --check app.js
```

## Custom Slate JSON

Use the in-app template button or paste data in this shape:

```json
{
  "slateName": "Tonight's college board",
  "updatedAt": "2026-03-19T19:30:00-04:00",
  "disclaimer": "Optional note",
  "markets": [
    {
      "id": "example-bet-id",
      "game": "Away Team @ Home Team",
      "tipoff": "2026-03-19T19:30:00-04:00",
      "competition": "college",
      "league": "Men's College Basketball",
      "marketType": "spread",
      "book": "Your book",
      "selection": "Away Team +4.5",
      "side": "away",
      "line": 4.5,
      "projectionMargin": 2.1,
      "stdDev": 7.6,
      "seasonHitRate": 0.55,
      "recentHitRate": 0.63,
      "sampleSize": 28,
      "matchupBoost": 0.03,
      "injuryBoost": 0.01,
      "minutesRisk": 0.04,
      "americanOdds": -105,
      "notes": "Optional note"
    }
  ]
}
```

## Architecture

- `index.html` defines the static portfolio UI.
- `styles.css` contains the responsive visual system.
- `app.js` handles state, filters, rendering, custom JSON import, parlay copy, and the offline assistant.
- `engine.js` contains the reusable probability, EV, ranking, payout, and parlay logic.
- `sample-data.js` provides the bundled demo slate.

## Disclaimer

This project ranks probabilistic value spots from sample or user-provided data. It does not guarantee outcomes and should not be treated as financial advice.
