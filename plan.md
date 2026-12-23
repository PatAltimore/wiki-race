# Wikipedia image race: game plan

Dec 23, 2026 · @Pat

## Summary

Build it as a static site on GitHub Pages with Firebase (Firestore plus anonymous sign-in) for turn-based friend challenges. Both are free with no credit card, and nothing needs a server of your own.

- **Game shape:** a match is 5 quick rounds. Each round names a Wikipedia article, and players scroll a feed of about 30 images to tap the one that belongs to it. Faster and more accurate scores higher.
- **Playing friends:** turn-based, like the quick-round challenge games it is modeled on. You play first, send a link, and your friend plays the exact same 5 rounds whenever they open it.
- **Images:** pull random or themed articles with their lead image from the Wikipedia API. Use themes from the start, because fully random articles are often obscure, and map, flag and portrait shots look too alike to race on.
- **Why not real-time first:** live play needs a server that holds a room open. That is a good later addition on Cloudflare’s free Durable Objects, but async challenges work for friends in different time zones and are much simpler to build.

## How a round plays

A round takes 10 to 30 seconds, and a match of 5 rounds takes about 2 minutes.

1. The challenger picks a theme (Animals, Landmarks, Food, Space, Art, or Chaos for anything).
2. The round shows the target, for example “Find: Giraffe”, with the article’s one-line description as an optional hint.
3. A vertical feed of about 30 thumbnails appears, with no captions. The target is placed at a random position, and the rest are decoys from the same theme.
4. The player scrolls and taps. A correct tap stops the clock. A wrong tap shakes the card and adds a 2-second penalty.
5. Points depend on time: up to 1,000 per round, falling as the seconds tick, with 0 after 30 seconds.
6. After the round, the feed shows the captions so players learn what each image was, with a link to the article.
7. After 5 rounds, the result screen compares both players round by round, then offers a rematch.

## Getting images from Wikipedia

One Action API call can return a batch of articles with their lead image, so a whole round costs one or two requests.

- **Random mode:** `api.php?action=query&generator=random&grnnamespace=0&grnlimit=20&prop=pageimages|description|pageprops&piprop=thumbnail|name&pithumbsize=400&format=json&formatversion=2&origin=*`. Ask for more than you need, since many random articles have no image.
- **Themed mode:** swap the generator for `generator=categorymembers&gcmtitle=Category:<theme>` on a short list of hand-picked categories per theme, then shuffle. This gives decoys that are fair and recognizable.
- **Calling from the browser:** add `origin=*` so Wikipedia answers a script on your page. Those requests are treated as logged out ([Cross-site requests](https://www.mediawiki.org/wiki/API:Cross-site_requests)).
- **Rate limits:** since March 2026 Wikimedia gives anonymous and browser traffic low limits ([announcement](http://www.mail-archive.com/cloud@lists.wikimedia.org/msg02514.html)). One third-party summary lists 10 requests a minute per IP for unidentified clients and 200 with a proper User-Agent ([summary](https://github.com/fuzheado/Wikipedia-AI-Skills/blob/main/.claude/skills/wikimedia-api-access/SKILL.md)); I could not open Wikimedia’s own limits page to confirm. The design below stays far under either: the challenger’s browser fetches the match once, and the opponent makes no API calls at all.
- **Licensing:** PageImages returns only free-licensed images unless you add `pilicense=any` ([task note](https://phabricator.wikimedia.org/T152216)), so leave it off. Free still means credit is due: fetch author and license for each image from Commons with `prop=imageinfo&iiprop=extmetadata` and show them on the reveal screen with a link to the file page.
- **Filtering unsuitable images:** the API has no safe-content flag, so filter in layers. Use curated theme categories, drop disambiguation pages (`pageprops`), skip file names that suggest maps, flags, logos, coats of arms and diagrams, and add a Report button that writes to a blocklist in your database. Keep Chaos mode clearly marked as unfiltered.
- **Image loading:** thumbnails come from upload.wikimedia.org. Lazy-load them and preload the first screen before the clock starts, so a slow connection does not cost points.

## Free multiplayer setup

Firebase is the pick: Firestore stores each challenge, anonymous sign-in gives every player an id, and GitHub Pages serves the game. No credit card is needed on the free Spark plan ([pricing plans](https://firebase.google.com/docs/projects/billing/firebase-pricing-plans)).

| Option | Free allowance | Fits this game | Catch |
| --- | --- | --- | --- |
| [Firebase Firestore](https://firebase.google.com/docs/firestore/quotas.md.txt) | 1 GiB stored, 50,000 reads and 20,000 writes a day | Async challenges, profiles, leaderboards | Live play is possible but clunkier; daily caps reset at midnight Pacific |
| [Supabase](https://supabase.com/pricing.md) | 2 projects, 500 MB database, 200 live connections, 2 million realtime messages a month | Same as Firebase, with SQL | [Pauses after 7 days of low activity](https://supabase.com/docs/guides/platform/free-project-pausing.md), awkward for a game played now and then |
| [Cloudflare Workers + Durable Objects](https://developers.cloudflare.com/durable-objects/platform/pricing) | 100,000 requests a day, 5 GB SQLite storage | True real-time rooms over WebSockets | You write and deploy server code |
| [Firebase Realtime Database](https://firebase.google.com/docs/database/usage/limits.md.txt) | 100 simultaneous connections on Spark | Live rooms without server code | 100 connections is fine for friends, not for a public game |
| Peer-to-peer (WebRTC) | Free | Live play between two browsers | Still needs a signaling service, and connections fail on some networks |

A match uses roughly 5 to 10 reads and writes per player, so the Firestore free allowance covers thousands of matches a day. Add a Cloudflare room later if you want a live “race now” mode.

**Fairness:** the challenger’s browser builds the match (5 targets, 30 images each, in a fixed order) and saves it in the challenge record. The opponent loads that record, so both see identical feeds. Scores are timed in the browser, which a determined friend could fake; that is acceptable for a friends game, and a server-checked timer can come with the live mode.

## First playable version

The first version is a full challenge loop between two friends, with no accounts beyond a nickname.

- **Solo practice:** play a 5-round match against the clock, no sign-in needed, to tune the feel.
- **Themes:** 4 to 6 curated themes plus Chaos, each backed by a short list of Wikipedia categories.
- **Match builder:** fetch articles with images, filter them, pick 5 targets and 29 decoys each, and save the set.
- **Challenge link:** after you play, the game makes a link like `/c/AB12CD` to text a friend. Opening it plays the same match.
- **Scoring:** time-based points per round, a wrong-tap penalty, and a round-by-round comparison at the end.
- **Nickname and anonymous sign-in:** pick a name once; Firebase anonymous sign-in keeps it on that device.
- **Rematch:** one tap starts a new match with roles swapped.
- **Reveal and credit:** captions, article links, and author and license lines after each round, plus an About page with the Wikipedia and Commons credit.
- **Phone-first scrolling:** a single-column feed with large square thumbnails, momentum scrolling, a sticky target bar at the top, and a visible timer. Disable pinch zoom on the feed so a stray gesture is not a tap.
- **Report image:** a button on the reveal screen that adds a file to the blocklist.

## Later additions

Add these once friends are playing the first version, roughly in this order.

- **Friends list and inbox:** save friends after a first challenge, and show matches waiting on you and on them.
- **Streaks and stats:** win streak per friend, average find time, best theme.
- **Theme levels:** earn experience per theme to unlock harder modes, such as smaller thumbnails, more decoys, or decoys from closely related articles.
- **Daily race:** one shared match a day for everyone, with a daily leaderboard and a shareable result line. Your pentomino game already has this daily pattern.
- **Custom themes:** a player types a Wikipedia category, and the game checks it has enough images before allowing it.
- **Group challenges:** send one match to several friends and rank them all.
- **Live race mode:** two to six players in a room on Cloudflare Durable Objects, seeing each other’s progress, with the server keeping time.
- **Accounts that carry over:** link the anonymous account to Google sign-in so progress moves between devices.
- **Power-ups:** earned, not bought, such as “reveal the row” or “freeze the clock for 3 seconds”.
- **Other languages:** point the API at another language edition of Wikipedia.

## Build order for Claude Code

Copy the whole block into Claude Code in a new, empty repo, then ask it to do one step at a time and check in after each. “Image Race” is a working name; swap in your own.

```text
Project: "Image Race", a free web game. Friends race to find the image that matches a named Wikipedia article by scrolling a feed of about 30 Wikipedia thumbnails. A match is 5 rounds; you play first, send a challenge link, and your friend plays the same 5 rounds. Static site on GitHub Pages, Firebase (Firestore + anonymous auth, free Spark plan) for challenges. No paid services. Phone-first.

Work through these steps one at a time. Stop after each step, tell me how to test it, and wait for me.

1. Scaffold: Vite + vanilla TypeScript (or Svelte), a GitHub Actions workflow that deploys to GitHub Pages, and a placeholder home screen with Play, Challenge and About.

2. Wikipedia image service: a module that calls the Action API from the browser with origin=*. Support random mode (generator=random) and themed mode (generator=categorymembers over a list of categories per theme in themes.json). Request pageimages (thumbnail 400px, free licenses only), description and pageprops. Drop pages with no image, disambiguation pages, and file names matching maps, flags, logos, coats of arms, locator and diagram patterns. Batch requests, wait at least 1 second between calls, and back off on HTTP 429. Write unit tests with saved sample responses.

3. Solo round: build the match (5 targets, each with 29 decoys from the same theme, shuffled, stored as a plain JSON object). Show a sticky target bar with the title and optional hint, a single-column scrolling feed of square thumbnails, and a timer that starts after the first screen of images has loaded. Correct tap ends the round; wrong tap shakes and adds 2 seconds. Score up to 1000 points, falling linearly to 0 at 30 seconds.

4. Reveal and credit: after each round show captions, article links, and author and license fetched from Commons (prop=imageinfo&iiprop=extmetadata). Add an About page crediting Wikipedia and Wikimedia Commons. Add a Report button that saves the file name to a blocklist.

5. Challenges with Firebase: anonymous auth and a nickname. Save the match JSON and the challenger's per-round results to a Firestore "challenges" document with a short code. A link /#/c/CODE loads that exact match for the opponent, who makes no Wikipedia API calls for the feed. Show a round-by-round result screen and a Rematch button. Write Firestore security rules so players can only write their own results.

6. Polish for phones: momentum scrolling, no accidental zoom, image preloading, a loading state, sound and haptic feedback on correct and wrong taps, and a result card players can share. Then add a simple inbox of open challenges stored per player.
```

Later additions from the list above can each be a follow-up prompt once step 6 works.
