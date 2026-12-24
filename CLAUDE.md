# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

A Korean-language to-do app with one list shared by everyone who opens it: static page + one Vercel function + Upstash Redis. No dependencies, no build step, no linter. UI text, code comments, test names and commit messages are in Korean.

## Commands

```bash
npm test                                                          # all tests
node --test test/api.test.js                                      # one file
node --test --test-name-pattern="마감일 표시" test/todo-core.test.js  # one test
```

Tests need no network or credentials: `test/fake-redis.js` imitates the Upstash REST endpoint in memory, supporting only the commands the API uses. Extend it when the API needs a new Redis command.

## Deployment

Pushing to `main` deploys to production in two places, so do not push work that depends on infrastructure that does not exist yet:

- Vercel (https://todo-six-chi-16.vercel.app): page and API. The API needs `KV_REST_API_URL` and `KV_REST_API_TOKEN`, which come from the Upstash for Redis Marketplace integration; without them it returns 503.
- GitHub Pages (https://seongjung-dy.github.io/todo/): page only. It calls the Vercel API cross-origin.

`app.js` hard-codes the Vercel production URL for any host that is not `localhost`, `127.0.0.1` or `*.vercel.app` (including `file://`). Opening `index.html` directly therefore reads and writes the real shared list.

On `localhost` the page calls `/api/todos` on the same origin, so a plain static server shows the UI with a connection error, and edits stay queued in localStorage. There is no local server script in the repo.

## Architecture

**`todo-core.js` runs in both the browser and the function.** It holds all pure logic. It is a classic script that defines a global `TodoCore` and also sets `module.exports`; keep it (and `app.js`) free of ES module syntax, since modules do not load over `file://`.

**Changes are operations, never whole lists.** An op is `{opId, type: 'set', id, fields}` with only the changed fields, or `{opId, type: 'delete', id}`. This is what makes concurrent use safe, and several parts rely on it:

- Ops are idempotent, so the client can resend them after a failure.
- `api/todos.js` stores each field separately in one Redis hash (`todos`, field `<id>:<name>`), so simultaneous edits to different fields both survive.
- Editing an item someone else deleted leaves a partial record; `toList` hides anything without `text` and `createdAt` so it does not reappear.
- The server silently drops invalid ops instead of rejecting the request, so a bad op cannot block a client's queue forever.
- `OPS_PER_REQUEST` (`app.js`) must not exceed `MAX_OPS` (`api/todos.js`). An oversized batch gets a 400 and is retried forever, blocking the queue.

A new todo field must be added in `cleanOp` and the defaults in `toList` (`todo-core.js`), and in `FIELDS` and `decode` (`api/todos.js`).

Removing or renaming a field needs more care: `fromHash` calls `decode[name]` for every field stored in Redis, so a leftover field without a decoder makes every request return 503. Keep the decoder until the stored data is cleaned up. The same applies to rolling back a deploy that added a field.

**Client state is `{server, queue}`**: the last list from the server plus ops not yet confirmed. The UI always renders `applyOps(server, queue)`. The state is kept in localStorage (`todo-shared`) and re-read before each write because tabs share it. All mutations go through `change(ops)`; `sync()` runs one request at a time, POSTing queued ops or GETting when there are none, and also runs every 20 seconds while the page is visible.

**Rendering reuses `<li>` elements by todo id** (`rows` in `app.js`) so that focus and an open edit form survive background syncs. Do not replace it with a full re-render.

**Legacy data**: the `todo-app` localStorage key holds lists from before the shared version. They are uploaded only when the user clicks the import button, because uploading makes them visible to everyone.

## Product decisions

- There is no login by the owner's choice: anyone with the URL can read and edit the list.
- Due dates are `YYYY-MM-DD` strings compared against the viewer's local date, with `''` meaning none.
