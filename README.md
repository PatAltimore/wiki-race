# Wiki Race

Find the image that belongs to a Wikipedia article, fast. Challenge a friend with a link.

## Develop

```
npm install
npm run dev
npm test
```

## Firebase setup (needed for challenges; solo play works without it)

1. Create a project at https://console.firebase.google.com (free Spark plan).
2. Build > Authentication > Sign-in method: enable **Anonymous**.
3. Build > Firestore Database: create a database.
4. Publish the rules in `firestore.rules` (Firestore > Rules, paste and publish, or `firebase deploy --only firestore:rules`).
5. Project settings > Your apps > add a Web app and copy its config into `.env.local` (see `.env.example`).
6. Authentication > Settings > Authorized domains: add your GitHub Pages domain (`<user>.github.io`).
7. For deployment, add the same four values as repository variables (Settings > Secrets and variables > Actions > Variables): `FIREBASE_API_KEY`, `FIREBASE_AUTH_DOMAIN`, `FIREBASE_PROJECT_ID`, `FIREBASE_APP_ID`.

The web config is not a secret; the Firestore rules are what protect the data.

## Data layout

- `challenges/{code}`: small public-by-code record (theme, both players' nicknames and per-round results). Inbox, Friends and Stats are all computed from the player's own challenges, so there is nothing separate to keep in sync.
- `matches/{code}`: the 5 rounds of 10 to 40 images, depending on difficulty. Only read when someone is about to play.

If you published the earlier rules, republish `firestore.rules`. Challenges created before this split have no `matches` document and cannot be played.

## Live races (Cloudflare Worker + Durable Objects)

Live mode needs a small server because someone has to hold the room open and keep the time. It is
`worker/index.ts` (one Durable Object per room code) plus the game rules in `src/live/engine.ts`.
It does not use Firebase.

**Run locally**

```
npm run worker:dev                                   # server on ws://localhost:8787
$env:VITE_LIVE_URL="ws://localhost:8787"; npm run dev  # PowerShell; or put it in .env.local
```

Open two browser tabs: each tab is its own player. Create a room in one, join with the link in the other.

**Deploy (free Cloudflare account, no card needed)**

1. `npx wrangler login`
2. Edit `wrangler.toml`: set `ALLOWED_ORIGINS` to your site's origin, e.g. `"https://YOUR_USER.github.io"`.
3. `npm run worker:deploy`. It prints a URL like `https://wiki-race-live.<you>.workers.dev`.
4. Use that with `wss://` as `VITE_LIVE_URL` in `.env.local`, and as the `LIVE_URL` repository variable for GitHub Actions.

**How it works**

- The host picks a theme; the server fetches the images from Wikipedia (with a proper User-Agent) and builds the match.
- The server sends each round's thumbnails and the target's name, but never which image is the target. Taps are sent to the server, which answers right or wrong and measures time on its own clock (wrong taps cost 2 s, as in solo play).
- Players see each other's progress (wrong-tap counts, who has found it and how fast) but not which cards others tapped.
- A round ends when everyone has found it or at 30 s. Rooms hold 2 to 6 players and live in memory: if every player disconnects, the room is gone.

## Custom categories

On the theme screen (and in the live race lobby) you can type any Wikipedia category, such as `Castles in Wales`. The game uses its articles that have a freely licensed image, plus a few subcategories if the category is a small parent. It needs enough images to fill the feed (10 on Easy, up to 40 on Master). All custom categories share one XP bar and level, and Lookalikes isn't available for them.
