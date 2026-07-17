# ledger

a fast, offline-first pwa for taking notes and tracking media. built with react and firebase.

## setup

you'll need node.js and a firebase project with firestore and email/password auth enabled. 

1. clone the repo and run `npm install`
2. copy `.env.example` to `.env` and fill in your keys:
   - firebase config (from your project console)
   - tmdb read token (for movies/tv)
   - twitch client id & secret (for igdb game searches)
   - youtube api key
3. run `npm run dev` to start the local development server.

if you want to deploy it in production, run `npm run build` and host the `dist` folder anywhere that serves static files (like firebase hosting, vercel, or netlify).

for the media apis and push notifications to fully work, there are two cloudflare workers included in the repo:
- `cloudflare-worker/`: proxies igdb api requests securely using your twitch credentials. deploy with `npx wrangler deploy`.
- `push-worker/`: runs a cron job twice a day to send reminders for due tasks. deploy with `npx wrangler deploy` and set your firebase service account secrets using `wrangler secret put`.

## how to use it

it's a markdown editor combined with a massive media tracker.

- **notes & to-do lists**: standard markdown works. if you write `- [ ] task`, it becomes an interactive checklist. checked items move to the bottom automatically while keeping your indentation intact. tag tasks with `(A)`, `(B)`, or `(C)` to prioritize them.
- **today & up next workflows**: tasks in a note tagged "up next" with a date of "today" automatically sync into your daily "today" note. it keeps your daily focus sharp while keeping your long-term backlog organized.
- **quick add**: use the global quick add shortcut to instantly jot down a new task, note, or search for a movie/game to add to your backlog.
- **fuzzy finding**: there's a powerful fuzzy search for literally everything. you can quickly jump between notes, media, or settings without needing your mouse.
- **notifications & reminders**: the app hooks into web push notifications via a background cloudflare cron job. it sends you daily reminders for tasks on your "today" list so nothing slips through the cracks.
- **media tracking**: track movies, shows, games, books, or youtube videos. add them to your backlog ("up next" gallery) using the quick add menu.
- **watching & episodes**: track your exact progress. update the current episode or chapter you are on directly from the interface.
- **ratings & edits**: rate the things you've finished using custom emojis. there's an edits feed that acts as a log of all your media updates and notes changes over time.
- **custom covers**: don't like the default poster? you can use the custom picker to swap out the cover art for any piece of media in your library.
- **favorite characters**: keep a dedicated list of your favorite characters from the media you consume.
- **calendar & premieres**: a built-in calendar view that automatically highlights when your tracked tv shows have new episode premieres. 
- **notifications**: the app sends web push notifications to remind you of due tasks, thanks to the background cloudflare cron job.

## how it works

the architecture is designed to be extremely fast and work flawlessly on mobile devices as a pwa.

- **offline-first**: it uses firebase firestore with indexeddb persistence. you can open the app and write notes instantly without a network connection. it syncs in the background when you're back online.
- **performance**: the main bundle is kept small by aggressively code-splitting. heavy dependencies like the drag-and-drop library and firebase messaging are lazy-loaded only when you actually use them. the media galleries use css hardware acceleration and content-visibility to keep scrolling locked at 60fps even with hundreds of posters.
- **caching**: media metadata from external apis is cached in memory and then persisted in firestore. this stops the app from hitting rate limits and makes loading your backlog instant.
- **push workers**: the cloudflare push worker runs completely on the edge. it uses firestore's rest api to bypass the heavy firebase admin sdk, queries for any tasks due today, and sends web push notifications via the fcm v1 api.
