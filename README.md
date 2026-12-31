# Code Blocks

[![CI](https://github.com/vrund1999-ai/code_blocks/actions/workflows/ci.yml/badge.svg)](https://github.com/vrund1999-ai/code_blocks/actions/workflows/ci.yml)

Build apps without writing code. Lay out your screens by dragging elements, make them do things by connecting blocks with arrows, and press **▶ Run** to use your app straight away.

## See it in action

A stock price board built in the editor, then run: a List, two Texts and seven blocks. Shown at double speed, with made-up sample prices.

![Building a stock price board in Code Blocks, then running it while the blocks light up and the prices update](https://github.com/vrund1999-ai/code_blocks/blob/pr-assets/readme/stock-board.gif?raw=true)

## Getting started

```bash
npm install
npm run dev        # open http://localhost:5173
npm run dev:server # server runtime at http://127.0.0.1:8787/api (accounts, table rows, deployed workflows)
npm test           # unit tests (engine, editor, server)
npm run build      # production build of the editor (apps/editor/dist)
npm start          # build, then serve the editor, published apps and the API from one server
```

Use Node 24 (see `.nvmrc`). The repo is an npm workspace: run every command from the root, and `npm install` links the packages together.

## Hosting

`npm start` builds the editor and starts the server, which then serves everything from one address: the editor at `/`, published apps at `/app/:slug` and the API at `/api`. It listens on `127.0.0.1:8787`; put it behind a proxy that handles https (such as Caddy or nginx) and set `TRUST_PROXY=1`. Settings come from the environment:

| Setting | What it does |
| --- | --- |
| `PORT`, `HOST` | Where the server listens (`127.0.0.1:8787`). `HOST=0.0.0.0` lets other computers reach it directly |
| `DB_FILE` | The SQLite database (`apps/server/data/code-blocks.db`) |
| `SECRETS_KEY` | 32 random bytes as base64 (`openssl rand -base64 32`), the key that encrypts secrets. Without it, the server makes `secrets.key` next to the database: keep that file, and keep it out of database backups |
| `TRUST_PROXY=1` | Behind a proxy: take the visitor's address and https from `X-Forwarded-For` and `X-Forwarded-Proto` |
| `STATIC_DIR` | Where the built editor is (`npm start` uses `apps/editor/dist`) |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `MAIL_FROM` | The SMTP server that sends password reset emails, the links confirming an address and the *Email me* block’s emails (port 587 with STARTTLS by default, or 465), and who they come from, like `Code Blocks <hello@example.com>`. Without `SMTP_HOST`, emails are written to the server's log |
| `PUBLIC_URL` | Where people open the editor, like `https://blocks.example.com`, for the links in emails. Needed with `SMTP_HOST` |
| `MAIL_LOG_FILE` | Without SMTP: also write each email to this file, one JSON per line (the end-to-end tests read it) |
| `ANTHROPIC_API_KEY` | Turns on *Describe your app* and *Change this app*, which send what people type (and, to change one, their app) to Claude (Anthropic) and cost money each time. `GENERATE=on` turns it on with another sign-in such as `ant auth login`; `GENERATE=off` turns it off |
| `GENERATE_DAILY_LIMIT`, `GENERATE_TOTAL_DAILY_LIMIT` | How many requests to Claude one account, and everyone together, may make a day: 10 and 100 by default |
| `RATE_LIMITS=off` | Turns off the limits on sign-ins, sign-ups and requests (`apps/server/src/limits.ts`). They're counted in the database, so servers sharing `DB_FILE` count together |
| `ALLOW_PRIVATE_ADDRESSES=1` | Lets projects send requests to the server's own network (localhost, 192.168.…, the cloud metadata address). Only for a server on your own computer; `npm run dev:server` turns it on |

## Testing

| Command | What it does |
| --- | --- |
| `npm test` | Unit tests (Vitest) for the engine, the editor and the server, next to the code (`packages/*/src/**/*.test.ts`, `apps/*/src/**/*.test.ts`) |
| `npm run test:coverage` | Unit tests with a coverage report in `coverage/`. Fails if coverage drops below the floor in `vitest.config.ts` |
| `npm run e2e:install` | One-time: download the Chromium build Playwright uses (`e2e:install:all` adds Firefox and WebKit) |
| `npm run test:e2e` | Browser end-to-end tests (Playwright, Chromium) in `e2e/` |
| `npm run test:e2e:ui` | The same tests in Playwright's interactive UI mode |
| `npm run test:e2e:all` | End-to-end tests in Chromium, Firefox and WebKit |
| `npm run check` | Type-check (engine, editor and tests), unit tests and production build |

The end-to-end tests start a dev server on port 4173, the server runtime on port 8787, and a server set up like a hosted one on port 8788 that serves the built editor (`e2e/hosting.spec.ts`), all with their databases in memory. They start them by themselves, or reuse ones that are already running. A running `npm run dev:server` is reused too, so stop it if it is older than your code. After a failure, `npx playwright show-report` opens the report with screenshots and traces.

`e2e/visual.spec.ts` compares screenshots with ones taken on Linux, so it only runs there (CI). After changing the looks on purpose, download the failed run’s results (`gh run download <run> -n playwright-report`) and copy each `…-actual.png` over the picture of the same name in `e2e/visual.spec.ts-snapshots/`.

How the end-to-end tests are organised:

- **`e2e/support/fixtures.ts`:**
  - Every test fails if the page logs a console error.
  - `seed()` stores a project in localStorage before the app starts.
  - `test.use({ signedIn: true })` starts each test of a file signed in to a new account, for tests of the server features.
  - Tests start with the first-visit tutorial already seen, so its card doesn't cover the editor; `test.use({ tutorial: true })` turns it back on.
- **`e2e/support/projects.ts`:** builds test projects with the app's own model code.
- **`e2e/support/api.ts`:** `fakeApi()` answers web requests from a fake API, so tests never use the real internet.
- **`e2e/support/AppPage.ts`:** a page object with helpers for dragging, connecting blocks, running the app and so on.
- **`e2e/accessibility.spec.ts`:** runs axe on the main screens and fails on any finding. A new panel or menu should get a scan there.
- **No fixed waits:** use Playwright's auto-retrying `expect`, and use `page.clock` for anything timed.
- **Clicks right after a drag:** for 50 ms after a drop, dnd-kit ignores clicks, and tests can click that fast. Use a helper that retries until the click has an effect, such as `linkSetting()`.

**CI:** GitHub Actions (`.github/workflows/ci.yml`) runs on every pull request and every push to `main`. It has two jobs:

- type-check, unit tests with coverage, and the build
- end-to-end tests in Chromium, against the production build

The Playwright report and coverage are uploaded as artifacts. To also run Firefox and WebKit, start the workflow by hand with **all_browsers**.

## How it works

On a first visit, a short **tutorial** walks through building an app with a button that says hello. Start it again any time from *Projects* → *🎓 Tutorial*.

- **🎨 Design tab:** drag Boxes, Text, Buttons, Text Boxes, Checkboxes, Dropdowns, Number Boxes, Sliders, Date Pickers, Images, Icons, Links, Dividers, Spacers and Lists onto a screen. Click any element to change it in the Settings panel. Use 🔗 *link* to tie a setting to a variable, so it updates live. The *Style* section sets an element's size, space around it, rounded corners, shadow and font. With nothing selected, *App theme* sets the colours, font and corners of every screen, or picks a ready-made theme.
  - The **Layers** panel shows the screen as a tree. Click a row to select an element, even one deep inside boxes, and double-click to rename it. Drag a row to move its element, including into or out of boxes; Alt+arrow keys move the selected element too.
  - Drop elements inside a **List** to design a card that repeats for every item. Inside a card, 🔗 *link* can show *a field of this card's item*, such as a contact's name.
  - Set a Box's *Arrange items* to **In a grid** to lay its items out in equal columns, or set a List's *Cards per row* to show its cards side by side, like a gallery.
- **⚡ Logic tab:** a node graph.
  - ✨ *Tidy up* lines every block up neatly, left to right; Undo puts them back.
  - 💬 *Comment* adds a sticky note, and ▢ *Group* draws a named frame (around the selected blocks, if any). Moving a frame by its title strip moves what's inside it, and removing it keeps the blocks. Click one to give it a colour or change its size. They're copied, cut, pasted and duplicated like blocks, and a group takes what's inside it. Comments aren't part of a published or deployed app.
  - **My blocks:** add a *Define block*, name it, list its inputs and wire its steps below it; *Give back* ends it with a result. It then appears under *My blocks*, to use as often as you like. Each use has its own inputs and results. To give back more than one value, add them under *Also gives back*: each gets a name, an input on *Give back* and an output on the block.
  - **When…** blocks start things, for example *When button clicked*, *When key pressed*, *When list item clicked* or *When mouse over*.
  - White arrows decide what happens next: **Do…** blocks, and **Decide & repeat** blocks such as *If*, *Repeat* and *For each*.
  - Coloured dotted wires carry **Values** into blocks, such as numbers, maths and comparisons.
  - **Text** blocks change, search, replace and split text. **Dates & times** blocks give today's date, show dates the way people read them (*15 November 2026*), add days or months, count the days between two dates and compare them. Dates are written like `2026-11-15` or `2026-11-15 14:30`. **Lists & records** blocks find, sort, filter and join list items. For a list of records, they can work on one field, such as sorting people by `age`.
  - **Records** group values under named fields, like a contact card (`name: Ada, age: 36`). Build one with *Make record*, then read it with *Get field*. Records can be kept in a variable or added to a list.
  - **Tables** blocks read and change the rows of your data tables: *Get rows* (all of them, or where a column has a value), *Add row* (from a record), *Update row* and *Delete row* (by row id). Rows come out as records, such as `id: 1, Name: Ada`.
  - **On the server** blocks run on the server once the project is deployed, even with the editor closed: *When web address is called* (another website or app calls `/api/hooks/<project id>/<name>`), *Email me* (emails the project’s owner and nobody else, once the address is confirmed, up to 20 a day for each project and 50 for each account), *When form is sent* (the app's *Send form to server* block sends a record, such as what was typed into a form), and *On a schedule* (every few minutes or hours, or every day at a time). *Reply* answers a web address or form. Select one of their blocks and use **Try it** (or **Run now** for a schedule) to run it once on the server with sample data, without deploying; the reply shows in the settings and the blocks that ran in the Run log.
  - *Fetch from API* loads data from the web. Its JSON answer becomes records and lists, and *Pick field* (such as `current.temp`) takes one value out of it. *If it fails* runs when the server answers with an error or can't be reached. Set *Send from* to *The server* for APIs that don't let apps in a browser read their data (CORS); the Code Blocks server then sends the request. It never fills in secrets, so to use an API key, call a server workflow's web address instead.
  - Wires only connect where they make sense. Drag a wire out of a pin and let go on empty space to pick from the blocks that fit it; the one you pick is added already connected. Without a mouse, use the *Wires* section of a block's Settings, and move a selected block with the arrow keys.
- **Preview width:** the design canvas shows your screen as a phone, tablet or desktop. Drag the frame's right edge (or focus it and use the arrow keys) to see it at any width in between.
- **▦ Data tab:** design your app's **tables**, like the header row of a spreadsheet. Add a table (such as *Contacts*), then add *Text*, *Number* and *Yes / No* columns, rename them, reorder them and remove them. Every row also gets an automatic `id`. Under the columns, add, edit and delete the table's **rows**. Tables are saved with the project; rows are kept by the server (`npm run dev:server`) in a SQLite database. When signed in, deleting a table or project removes its rows from the server 30 days later (with a deleted project's secrets and saved values too), so undo can still bring them back until then; a published app or deployed workflow that still uses a table keeps its rows.
- **▶ Run:** the app becomes live, both on the design canvas and in the preview beside the graph. Each block glows as it runs, and each value wire shows the last value that passed through it (point at it to see the whole value). The **Run log** under the preview lists every block that ran, with the values it used; click a line to jump to its block. A block that isn't set up properly is outlined in red, and the toolbar shows *show me*, which takes you to it.
- **⏸ Pause and step:** right-click a block (or use its Settings) and choose *Pause here when running*. The app stops before that block and the Logic tab shows the variables as they are; *Step* runs one block at a time and *Continue* carries on to the next pause point. Pause points aren't saved with the project, and server workflows don't pause.
- **👤 Sign in:** building and running apps works without an account. The server features (the ☁ Server menu, table rows, *Try it* and requests sent from the server) need one: create it with an email and a password from the 👤 button. A project belongs to the first account that uses it on the server. Signing up emails a link that confirms the address, which *Email me* needs; nothing else does. The 👤 menu also sends that link again, resets a forgotten password by email, changes the password or email, and deletes the account with its projects on the server. 📁 Projects → **👥 Share** invites people by email to look at or edit a saved project: once they confirm that address, the invitation’s link opens it, and it shows under *Shared with you*. They can run it and make their own copy; those who can edit take turns with you (**Start editing** / **Done editing**, or **Take over** for the owner). Nobody sees your table rows or secrets, and only you can publish, deploy or delete.
- **🔗 Publish:** puts a copy of your app on a link anyone can open, without the editor or an account (signing in is needed to publish). Publish again after editing to update it; the link stays the same. Visitors can see the rows of your tables but not change them. To let them add rows, such as a guestbook or a sign-up list, pick what they can do under each table in the Data tab. Requests with *Send from: The server* work for visitors too, but only as the published blocks make them: a typed-in web address exactly, and an address built from values only on a site the app names in its blocks or variables (such as `https://api.example.com/`). They're limited to 20 a minute per visitor and 60 per app, and redirects aren't followed.
- **Download as a web page:** from the Projects menu, one HTML file that runs the app by itself. Data tables and server workflows need the server, so they don’t work in it.
- **Value blocks of your own:** set *Define block* to be used as a value and it has no white arrows. Your blocks are also offered when a wire is dropped on empty space, and a step that reads a value from outside its block is flagged.
- **Tablets:** hold a finger on an element or block for its menu. In narrower windows the side panels slim down and the Logic tab’s preview opens over the blocks.
- **Phones:** the toolbar wraps and the side panels open as drawers from a bar at the bottom.
- **Sizes and styles:** Width and Height take pixels, a share like `50%`, or `fill`; the *Set style* block changes an element’s size, colours and other looks while the app runs.
- **All projects:** the Projects menu has a gallery with a picture of each app’s first screen, searchable by name.
- **Your own themes:** *＋ Save this theme* keeps the current colours, font and corners under a name, to use in any project in the same browser.
- **Local variables:** *Set local variable* and *Local variable* keep a value for one run only, matched by name. Each use of a block of your own has its own, and two runs never share one.
- **☁ Server:** *Deploy* sends the project to the server, which runs its *On the server* workflows from that copy. The button shows *Live*, or *Changes not deployed* after you edit; deploy again to update the server, or *Stop workflows* to take the project off it. The menu lists the project's web addresses (with a copy button), forms and schedules, and its latest runs with their errors and messages; *Show steps* lists a run's blocks and the values they used in the Run log. Its *Secrets* section keeps API keys and passwords on the server; the *Secret* block reads them in server workflows, they never reach the app, and runs show their values as •••.
- **Copy and paste:** Ctrl+C / Ctrl+X / Ctrl+V copy, cut and paste the selected element or blocks, and Ctrl+D duplicates them (⌘ on a Mac). Select several blocks with Ctrl+click or a Shift+drag box; their copies keep the wires between them. Ctrl+Z / Ctrl+Y undo and redo.
- **Right-click menus:** right-click an element (on the canvas or in Layers), a block, a wire or empty space in the Logic tab for what you can do with it, such as duplicating, moving, disconnecting or pasting blocks right there. In Layers and on blocks, Shift+F10 or the Menu key opens the menu too.
- **Explain:** *📖 Explain* on the Logic tab writes out what your blocks do in plain English, one part for each thing that starts them, with the values they use. Picking a line goes to its block. It is worked out in the editor, so it's free and nothing is sent anywhere.
- **Suggested fixes:** a block with a problem offers ways to put it right in one click, such as picking a button for it or making the variable it needs; Undo takes a fix back. For other problems, *✨ Ask Claude to fix it* opens *Change this app* with the request written out.
- **Accessibility checks:** a ♿ button on the canvas lists what would make your app hard to use: images with no description, fields, buttons and links a screen reader has nothing to call, and text too faint for its background. Picking one selects the element.
- **Several elements at once:** Ctrl+click or Shift+click on the canvas adds or removes elements (⌘ on a Mac); in Layers, Shift picks a run of rows, and Ctrl+A selects everything on the screen. Dragging from empty space draws a box that selects what it touches (with Ctrl/⌘ or Shift it adds to the selection; a Box or List is picked only when all of it is inside). Copy, cut, paste, duplicate, delete, drag and the right-click menu then act on all of them, and Settings changes what they have in common, such as the font or width.
- Projects are saved automatically: in your browser, or to your account when you're signed in, so they open in any browser you sign in to. The status next to the project name says where, and asks which copy to keep if the project was changed in another tab or browser. Use **Projects** to start from a template (Hello Name, Counter, To-do List) or from **✨ Describe your app**, where you say what you want and Claude builds a first version (needs an account, and a server with an API key). **🪄 Change this app** edits the open one the same way: you see a list of the changes first, and one Undo takes them back. Both can use data tables, server workflows, web requests and your own blocks; table rows, secrets and the addresses in your web request blocks are never sent. Signed in, **🕘 Version history** brings back an earlier copy: one is kept about every ten minutes while you work and before anything replaces it, and you can keep one under a name. Use **Export / Import** to move projects around as `.json` files. Imported and saved projects are checked first; a file that can't be opened says where it goes wrong, and files from older versions are upgraded.

## Code layout

The repo is an npm workspace with two packages:

- **`packages/engine`** (`@code-blocks/engine`): runs logic graphs. It is plain TypeScript with no React, DOM or Node code; its `tsconfig.json` leaves those types out to keep it that way. That lets the same engine run in the editor and, later, on a server. Import its files by path, such as `@code-blocks/engine/registry`.
- **`apps/editor`** (`@code-blocks/editor`): the React app you build apps in.
- **`apps/server`** (`@code-blocks/server`): runs graphs on a server with the same engine (Hono on Node). `POST /api/run` runs one event block of a graph sent with the request and returns the blocks that ran, the final variable values, messages and any error. Blocks that change or read the screen stop with a friendly message there. It also keeps the rows of data tables, deployed projects, saved values and secrets in SQLite (`apps/server/data/code-blocks.db`; set `DB_FILE` to change it), and runs the workflows of deployed projects: web addresses, forms and schedules. In development the editor forwards `/api` to it; hosted, it serves the built editor too (`site.ts`).

| Path | What's there |
| --- | --- |
| `packages/engine/src/` | Interpreter, the project file format with its check and upgrades (`project.ts`), graph types (`graph.ts`), data table types and row/record conversion (`tables.ts`), value conversions, block registry (`nodes/*.ts`) and the value previews used by live wires and the run log |
| `apps/editor/src/model/` | Project JSON types, element definitions, Zustand store (undo/redo, copy and paste), persistence |
| `apps/editor/src/runtime/` | Browser host for the engine (`controller.ts`), live state, run log, and the element `Renderer` |
| `apps/editor/src/designer/` | Drag-and-drop design canvas (dnd-kit), element palette, layers panel |
| `apps/editor/src/logic/` | Node-graph editor (React Flow), live wire values, run log panel. The Logic tab (`app/LogicWorkspace.tsx`) is loaded on its own, and published apps don't load the editor (`main.tsx`) |
| `apps/editor/src/app/` | Shell: toolbar, inspector, side panels, the Data tab (`DataView.tsx`), the ☁ Server menu (`ServerMenu.tsx`, with `SecretsSection.tsx`), the 👤 account menu (`AccountMenu.tsx`), the 🔗 Publish menu (`PublishMenu.tsx`) and the page visitors of a published app see (`PublishedApp.tsx`), *Try it* for server blocks (`TryPanel.tsx`) |
| `apps/editor/src/data/` | Server calls: who is signed in (`authStore.ts`), where the open project is saved (`projectSync.ts`, `projectsApi.ts`), publishing (`publishApi.ts`, `publishStore.ts`), table rows (`rowsApi.ts`), deploying and forms (`serverApi.ts`, `deployStore.ts`), trying server workflows (`tryApi.ts`) |
| `apps/editor/src/templates/` | Starter projects |
| `apps/server/src/` | Server routes (`app.ts`, `authRoutes.ts`, `projectRoutes.ts`, `publishRoutes.ts`, `rowRoutes.ts`, `workflowRoutes.ts`, `secretRoutes.ts`, `fetchRoutes.ts`), the SQLite database (`db.ts`) with accounts and sessions (`users.ts`), saved projects (`projects.ts`), published apps (`publications.ts`), table rows (`rows.ts`), deployed projects (`deployments.ts`), saved values (`store.ts`) and secrets, encrypted (`secrets.ts`), workflow triggers and schedules (`workflows.ts`), server host for the engine (`host.ts`) and its web requests (`http.ts`, which keeps them off the server's own network), rate limits (`limits.ts`), email (`mailer.ts`), the built editor when hosted (`site.ts`), runs (`run.ts`) and request checks (`validate.ts`) |
| `e2e/` | Playwright end-to-end tests of the editor, and their helpers (`e2e/support/`) |
| `tsconfig.base.json`, `vitest.config.ts`, `playwright.config.ts` | Settings shared by the whole repo |
| `.github/` | CI workflow and Dependabot config |

### Adding a block
Add a `NodeDef` to one of `packages/engine/src/nodes/*.ts`. It declares pins, settings, a plain-English `sentence`, an optional `validate`, and `execute` (for actions and flow) or `evaluate` (for values). The palette, the block UI, connection checking and the inspector all pick it up automatically. If a block's inputs depend on its settings (like the fields of *Make record*), declare them with `dynamicInputs(config)`. Blocks reach the outside world only through `HostApi` (for example `httpRequest` for web requests), which `apps/editor/src/runtime/controller.ts` implements for the browser and `apps/server/src/host.ts` for the server.

## Roadmap
All the planned next steps are listed in [docs/ROADMAP.md](docs/ROADMAP.md), and their completion is tracked in [docs/PROGRESS.md](docs/PROGRESS.md).
