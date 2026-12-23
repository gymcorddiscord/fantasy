# Tests

They check the site on a throwaway copy: a new database, made-up schools and gymnasts, and a pretend login.
Nothing here can reach the real database, and no secrets are needed.

| Command | What it checks |
| --- | --- |
| `npm run unit` | Rules in the site's code: scoring, the season calendar, draft order, pasted names |
| `npm run database` | Rules in the database: locks, waivers, trades, drafts, who can see and change what |
| `npm run build` | Builds the site as beta and as live. Run it before the next two |
| `npm run site` | The site in a real browser, at phone and computer sizes |
| `npm run speed` | Page speed on a mid-range phone, standings with many leagues, a busy draft night |
| `npm run all` | All of the above |

First time: `npm ci` here and in `../frontend`, the design system in the folder next to this repo, and
`apt-get install postgresql faketime` (Linux). `npx playwright install chromium` gets the browser.

They run on every push to beta and main (`.github/workflows/tests.yml`). A failure shows as a red cross.
`deploy.yml` runs `unit` and `database` too, on both branches, and publishes neither site if one of them fails. The browser tests only warn.

- **New database change:** put it in `db/migrations`. The tests apply it by themselves.
- **New league table:** also add it to `league_backups.tables()`, or a test fails.
- **Page too slow or too big on purpose:** raise the limit in `site/speed.test.ts`.
- Keep real player data, and security problems that aren't fixed yet, out of this folder.
- **Scroll bars:** every site test also reports anything a phone's scroll bar would cover (`site/scrollbar.ts`). A new page is opened by itself. A new pop-up is checked when a test opens it, so give it one.
