# Code Blocks — Roadmap

This file lists all the planned next steps and enhancements. Each item has an ID such as `BE-1`, and its status is tracked in [PROGRESS.md](PROGRESS.md).

Priority: **P1** comes next, **P2** is important but can wait, and **P3** is nice to have.

## Next up
All of the first P1 wave (v1 follow-ups, data tables and server workflows) is done. This is the order for the second wave:

1. ✅ **QE-10:** show React Flow's attribution again. A small fix, and React Flow asks that only Pro subscribers hide it.
2. ✅ **BE-13:** try server workflows without deploying, to finish the server workflow work from BE-6.
3. ✅ **BE-8**, then ✅ **BE-10:** a secrets store, and *Fetch from API* through the server, so API keys never reach the browser.
4. ✅ **QE-4:** validate the project file format. The server will soon store whole projects (PL-2), so it has to check them first.
5. ✅ **PL-1**, ✅ **PL-2** and ✅ **PL-3:** sign-in, projects saved on the server, and apps published to a shareable address.
6. ✅ **BE-11:** the server is ready to host: it serves the editor, limits sign-ins and requests, keeps requests off its own network, and encrypts secrets.

The third wave puts first what matters once real people sign up and visitors open published apps:

1. ✅ **QE-12:** signing out waits for saves, so the last change before signing out isn't lost.
2. ✅ **QE-3:** the bundle is split, so published apps don't load the editor, and the editor loads the Logic tab on its own.
3. ✅ **PL-8:** visitors can add rows to published apps (sign-up lists, guestbooks), as each table allows. Requests sent from the server for visitors moved to **PL-9**.
4. ✅ **PL-7:** password reset by email (SMTP), and account settings. **BE-9** (*Send email*) can use the same mailer.
5. ✅ **QE-5:** an accessibility pass, for the editor and published apps. Connecting blocks without a mouse moved to **QE-13**, and checks on the apps people build to **QE-14**.
6. ✅ **RT-4:** Stop cancels pending *Wait* blocks right away.

With no P1 items left, the fourth wave turns to the P2 items for people building apps:

1. ✅ **RT-5:** a *Go back* block, which returns to the screen shown before. The browser's own Back button in published apps moved to **RT-7**.
2. ✅ **LB-4:** math extras: round, min / max and remainder.
3. ✅ **EL-3**, then ✅ **EL-5:** number boxes and sliders, then links, dividers and spacers.
4. ✅ **UX-8:** "Where is this used?" for elements and variables.
5. ✅ **QE-13:** connecting and moving blocks without a mouse.
6. ✅ **QE-9:** more unit tests for the runtime controller, persistence and the model tree.

Smaller P3 fixes, such as ✅ **UX-12** (the Projects menu closing on mouse-leave) and ✅ **QE-15** (a slow server test), can be picked up between these.

The fifth wave carries on with P2 items for people building apps, starting with what everyday apps need most:

1. ✅ **LB-5:** date and time blocks: today, showing, adding, counting between and comparing dates.
2. ✅ **EL-6:** a date picker, raised to P2 since date blocks can now use what it gives.
3. ✅ **EL-4:** grid and column layouts.
4. ✅ **LB-9:** more events: a key pressed, a List card clicked, the mouse over an element.
5. ✅ **UX-7:** tidy up the logic graph with one click.
6. ✅ **UX-9:** a guided tutorial for first-time users, once the blocks above have settled.

The fifth wave is done.

The sixth wave finishes the P2 items, starting with how apps look and then making the editor quicker to use:

1. ✅ **EL-9:** app-wide themes: colours, font and corners for every screen, with ready-made themes.
2. ✅ **UX-4:** right-click menus in the Design and Logic tabs.
3. ✅ **UX-5:** selecting several elements at once on the design canvas, which works well with the right-click menus.
4. ✅ **UX-6:** comments and group frames in the logic graph, for bigger graphs (alongside Tidy up).
5. ✅ **LB-6:** custom reusable blocks. The biggest item here, and a large change to the engine.
6. ✅ **AI-1:** "Describe your app" builds screens and blocks. It needs a model API, a server route and limits on cost, so it comes last.

---

## 1. Backend (phase 2)
The engine (`packages/engine`) is free of React, DOM and Node code, and its type-check enforces that. It reaches the outside world only through `HostApi`, so the same interpreter can run on a server.

| ID | Item | Priority | Notes |
| --- | --- | --- | --- |
| BE-1 | Split into a monorepo: `packages/engine`, `apps/editor`, `apps/server` | P1 | Shipped: npm workspaces with `packages/engine` and `apps/editor`; the engine owns the graph types and is type-checked without DOM or Node types. `apps/server` is added by BE-2 |
| BE-2 | Server runtime (Node) that runs graphs using the shared engine | P1 | Shipped: `apps/server`, a Hono server with a server `HostApi` and a `POST /api/run` endpoint that runs one event block of a graph sent with the request. Blocks that touch the screen stop with a friendly message. Saved values are kept in memory until BE-3 picks a database; graphs are sent with each request until BE-6 adds server triggers |
| BE-3 | Visual **data tables**: a schema editor (columns, types) | P1 | Shipped: a *Data* tab where tables and their *Text*, *Number* and *Yes / No* columns are designed. Columns are saved in the project (`tables`); every row gets an automatic `id`. Rows are stored by the server in **SQLite** (Node's built-in `node:sqlite`), starting with BE-4 / BE-5 |
| BE-4 | Table data viewer/editor inside the builder | P2 | Shipped: rows under the columns in the Data tab, with add, edit and delete. The server keeps them in SQLite (`node:sqlite`, `apps/server/data/code-blocks.db`), by column id, through `/api/projects/:projectId/tables/:tableId/rows` |
| BE-5 | Table blocks: *Query table*, *Add row*, *Update row*, *Delete row* | P1 | Shipped as *Get rows* (with an optional *where column is* filter), *Add row*, *Update row* and *Delete row* in a new *Tables* group. Rows are records keyed by column name plus `id`. They run in the app (through the server's row routes) and on the server (`TablesApi` in `HostApi`) |
| BE-6 | Server workflow triggers: *On HTTP request*, *On form submit*, *On schedule* | P1 | Shipped as an *On the server* group: *When web address is called* (`/api/hooks/:projectId/:path`), *When form is sent* (sent from the app by *Send form to server*), *On a schedule* (every N minutes / hours, or daily at a time) and *Reply*. They run from a copy of the project sent with *☁ Server → Deploy*, kept in SQLite, so edits go live only when deployed again. The deploy and web address routes have no sign-in yet (PL-1, BE-11) |
| BE-7 | *Fetch from API* block (GET/POST, JSON result, pick a field) | P1 | Shipped: Get/Post/Put/Patch/Delete, a dotted *Pick field* path, JSON bodies from records, a *Headers* record, and an *If it fails* branch. It runs in the browser, so only APIs that allow browser apps (CORS) work, and headers such as API keys are visible to anyone using the app (see BE-8, BE-10) |
| BE-8 | Server-side secrets store for API keys | P1 | Shipped: *☁ Server → Secrets* adds, replaces and deletes a project's secrets; the server keeps them in SQLite and only ever sends their names back. The *Secret* block reads one in server workflows (it stops with a message in the app), and runs hide the values of secrets they read as ••• in replies, messages, errors, variables and run details. That hiding is a safety net: a workflow that changes a secret before showing it can still reveal it |
| BE-9 | *Send email* block | P3 | Needs the server runtime. The server can send email since PL-7 (`mailer.ts`, SMTP settings); a block would need limits of its own, so apps can't be used to send spam |
| BE-10 | Send *Fetch from API* requests through the server | P1 | Shipped: a *Send from* setting (*The app* / *The server*) and `POST /api/fetch`, for APIs that block browser apps (CORS). The proxy never fills in secrets, since anyone using the app could send them anywhere; apps that need an API key call a server workflow's web address, which uses the *Secret* block. Like the server workflows, the proxy may reach any address, so BE-11 has to limit it before hosting |
| BE-11 | Host the server runtime: a production build, deployment, and limits on where runs may send web requests | P1 | Shipped: `npm start` serves the built editor, published apps (`/app/*`) and the API from one server (`STATIC_DIR`, `--serve-editor`). Requests from server workflows and `POST /api/fetch` can't reach private addresses, checked on every connection, redirects included (`ALLOW_PRIVATE_ADDRESSES` for local use). Rate limits on failed sign-ins, sign-ups, `POST /api/fetch`, `POST /api/run`, and web address and form calls (`limits.ts`, `RATE_LIMITS=off`). Secrets are encrypted with AES-256-GCM (`SECRETS_KEY` or a key file). `TRUST_PROXY` for running behind a proxy that handles https. The counts are kept in memory, for one server (BE-14) |
| BE-14 | Share rate limits between server instances | P3 | The limits of BE-11 are counted in each server's memory and start over when it restarts. Running several copies of the server needs the counts in a shared place, such as the database |
| BE-12 | Clean up rows of deleted tables and projects | P3 | Shipped: the server notes a table taken out of a saved project, and a deleted project (`removals`), and 30 days later clears the rows (for a project also its secrets and saved values). A table that comes back is kept, and so is one a published app or deployed workflow still uses. Not cleared: data removed before this shipped, and data of projects never saved to the account |
| BE-13 | Try server workflows without deploying | P1 | Shipped: a *Try it* section in the settings of *When web address is called*, *When form is sent* and *On a schedule* (*Run now*). It runs the editor's current copy once on the server with sample data, through `POST /api/run` with `replies: true`, and shows the reply, messages and errors; the blocks that ran go to the Run log. Tries use the real tables and saved values |

## 2. Platform
| ID | Item | Priority | Notes |
| --- | --- | --- | --- |
| PL-1 | User accounts and sign-in | P1 | Shipped: email and password accounts (scrypt), 30-day session cookies, and project ownership (the first account to use a project on the server owns it). Signing in is optional; the server features need it. Not yet: password reset and account settings (PL-7), or limits on sign-in attempts (BE-11) |
| PL-2 | Cloud project storage (replaces localStorage) | P1 | Shipped: signed in, projects are saved to the account (`/api/projects`), with a version on each save so a copy changed in another tab or browser isn't overwritten without asking. Guests keep saving in the browser; export/import stay. A copy stays in the browser only while it can't be saved to the account, so account projects can't be opened while the server is unreachable. Deleting a project stops its server workflows, but its table rows and secrets stay with the account |
| PL-3 | Publish an app to a shareable URL | P1 | Shipped: *🔗 Publish* puts a copy of the project on `/app/:slug` (12 random characters), opened without the editor or an account. Publishing again replaces the copy and keeps the link. Visitors can read the rows of its tables but not change them; forms and web addresses work as before. Visitors can't send requests from the server (BE-10) or add rows yet (PL-8) |
| PL-4 | Share projects and collaborate | P3 | |
| PL-5 | Project version history and restore | P3 | Shipped: *Projects* → *🕘 Version history*, for signed-in people. The server keeps the copy a save replaces about every 10 minutes (`project_versions`), and always before *Change this app*, a restore, or a save over a copy changed elsewhere; a copy can also be kept under a name. Up to 30 automatic and 20 labelled copies per project; deleting the project deletes them. Restoring is one undo step and doesn't touch table rows. Not yet: history for guests, previewing a version before restoring it |
| PL-6 | Project gallery with thumbnails | P3 | |
| PL-7 | Password reset by email, and account settings (change email or password, delete the account) | P2 | Shipped: *Forgot your password?* emails a link (`/#reset=…`) that works once, for an hour, and signs out the account's other sessions. Email goes through an SMTP server (`SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `MAIL_FROM`, with `PUBLIC_URL` for the links); without one it's written to the server's log. The 👤 menu changes the password (signing out other browsers), changes the email (telling the old address), and deletes the account with its projects' saved copies, rows, secrets, saved values, deployments and published apps. Each change asks for the current password. Reset emails are limited to 3 an hour per email. Not yet: confirming a new email address before it's used |
| PL-8 | Visitor access for published apps: a per-table setting so visitors can add rows (sign-up lists, guestbooks) | P2 | Shipped: each table's *Visitors of the published app can* setting in the Data tab: see the rows (the default), see them and add new ones, or only add new ones without seeing any. `POST /api/published/:slug/tables/:tableId/rows` keeps only the table's columns, each as its column's kind, and allows 30 visitor rows a minute per project. Changing and deleting rows stays with the owner. Requests sent from the server moved to PL-9. There is no limit on how many rows visitors add in all |
| PL-9 | Let published apps send *Fetch from API* requests from the server | P3 | Shipped: `POST /api/published/:slug/fetch` sends what the published block asking would (`engine/publishedFetch.ts`): its method, its typed-in address exactly, or, for an address built from values, one on a site named in the blocks or variables; headers and data only when wired or typed in. 20 requests a minute per visitor and 60 per project; redirects aren't followed. The Publish menu warns when a built-up address has no named site |

## 3. Editor UX
| ID | Item | Priority | Notes |
| --- | --- | --- | --- |
| UX-1 | Copy / paste / duplicate for elements and blocks | P1 | Shipped: Ctrl+C/X/V/D and *Duplicate* buttons; several blocks can be selected and keep the wires between them; the clipboard works across projects. Several elements copy together since UX-5 |
| UX-2 | Layers panel: a tree outline of the screen | P1 | Easier selection of nested items. Shipped: select, rename, open/close rows, arrow keys, and hover to outline on the canvas |
| UX-3 | Drag a wire into empty space → suggest compatible blocks | P1 | Big help for beginners. Shipped: a searchable menu of blocks that fit, from outputs and inputs; the picked block is added already wired, in one undo step |
| UX-4 | Right-click context menus (design and logic) | P2 | Shipped: menus for elements (canvas and Layers), blocks, wires and empty space, where *Paste here* puts blocks at the pointer; Shift+F10 or the Menu key opens them in Layers and on blocks. Several selected elements share one menu (UX-5) |
| UX-5 | Multi-select in the design canvas | P2 | Shipped: Ctrl/⌘ or Shift+click on the canvas, Ctrl/⌘ or Shift in Layers, and Ctrl+A; copy, cut, paste, duplicate, delete, drag and the right-click menu act on them all. Box selection and shared settings moved to UX-15 |
| UX-6 | Comments and group frames in the logic graph | P2 | Shipped: sticky notes and titled group frames, added from the Logic tab’s buttons or right-click menus, or around selected blocks. A frame moves what’s inside it, *Tidy up* keeps its blocks together, and neither is part of a published or deployed app. Copying them and colours moved to UX-16 |
| UX-7 | Auto-arrange (tidy) the logic graph | P2 | Shipped: a ✨ *Tidy up* button on the logic graph, which Undo takes back. Groups of wired blocks are stacked top to bottom in their old order; in each, the white arrows read left to right from the *When…* block on one row, and value blocks sit in the column left of the block they feed. Blocks are spaced by their real size |
| UX-8 | "Where is this used?" for elements and variables | P2 | Shipped: a *Used by* list in the Settings panel for an element (the blocks that point at it) and in the Variables panel for a variable (its blocks, then the element settings 🔗 linked to it). Blocks are described by their sentences, and an event block also names the block it runs first; clicking one opens it in the Logic tab, and clicking a setting selects the element on its screen. Data tables could get the same list later |
| UX-9 | Guided onboarding tutorial for first-time users | P2 | Shipped: a card in the corner walks through building a button that says hello (add a button, label it, *When button clicked*, wire in *Show message*, run it). Each step moves on by itself once done and points at the part of the editor to use. It's offered once, on a first visit, in a new project *My first app*; *Projects* → *🎓 Tutorial* starts it again |
| UX-10 | Freely resizable preview (beyond phone/tablet/desktop) | P3 | Shipped: drag the right edge of the design canvas's frame, or use the arrow keys on it (Shift for bigger steps), from 280 px up to what the window has room for. The width is shown when it isn't a preset. It isn't remembered, and the preview beside the graph keeps the phone width |
| UX-11 | Touch / tablet support for the editor | P3 | |
| UX-12 | Projects menu: close on click-outside instead of mouse-leave | P3 | Shipped: the menu no longer closes when the mouse leaves it, so it stays open when deleting a project makes it shorter. It closes on a click elsewhere, on Escape, or when a project is opened. `persistence.spec.ts` no longer reopens the menu after deleting, which made *lists, switches between and deletes projects* flaky in CI (seen on #27) |
| UX-13 | Handle item-linked settings when an element is moved out of a List | P3 | Shipped: the Layers panel marks the element *⚠ not in a List*, and its setting says why it shows nothing, with an *Unlink* button. The link is kept, so moving the element back brings it back to life |
| UX-14 | Drag rows in the layers panel to move elements | P3 | Shipped: drag a row above, below or into another (below the last row of a box, further left puts it after the box); the screen row means the top. New elements can be dragged from the palette onto rows too. Several selected rows move together |
| UX-15 | Box selection and shared settings for several elements | P3 | Shipped: drag from empty canvas or the screen's background to draw a selection box (Ctrl/⌘ or Shift adds to the selection; a Box or List is picked only when all of it is inside, otherwise the box picks among its elements); Settings shows what the selected elements share and changes it on all of them, marking differing values *Mixed* |
| UX-16 | Copy, paste and colours for graph comments and groups | P3 | Split from UX-6: copy, cut, paste and duplicate leave notes and frames behind today; resizing them also needs a pointer |
| UX-17 | Toolbar fits narrower windows | P3 | Shipped: when it runs out of room the toolbar drops words a step at a time (the app's name, then the labels of Export, Import, Server and Publish, then the tabs, account and problem message), keeping icons and the buttons' names for screen readers. Every button fits down to 768 px; narrower phones are part of UX-11 |

## 4. UI elements and styling
| ID | Item | Priority | Notes |
| --- | --- | --- | --- |
| EL-1 | Dropdown (select) element | P1 | Shipped: typed choices or a linked list variable (with a field for records); works with the text box blocks and *When value changes* |
| EL-2 | List with item templates (cards with several fields) | P1 | Shipped: elements inside a List form a card that repeats per item, settings can show item fields, and card buttons pass their item to *When button clicked*. Text boxes, checkboxes and nested lists can't be repeated in cards yet |
| EL-3 | Number input / slider | P2 | Shipped as a *Number Box* and a *Slider*, with smallest and biggest numbers, a step and a starting value (a slider can show its number). Blocks read them as numbers kept within their ends, and a slider's on a step; *Get / Set text box value* and *When value changes* work with both. Like text boxes, they stay out of List cards |
| EL-4 | Grid / columns layout | P2 | Shipped: a Box can arrange its items *In a grid*, with 1 to 6 equal *Columns* (the setting shows only for grids); *Align items* lines items up within their cells. A List's *Cards per row* shows its cards side by side, like a gallery. Dropping into a grid goes where the pointer is, in reading order, and the drop bar takes no cell so nothing moves while dragging. Fewer columns on phones is EL-11 |
| EL-5 | Link, divider and spacer elements | P2 | Shipped: a *Link* opens a web page, an email (`mailto:`) or a phone number (`tel:`); other kinds of address, such as `javascript:`, are refused. Published apps open it in the same tab or a new one, as set; the editor's preview always uses a new tab. *Set text* changes its text. A *Divider* is a line (upright side by side), and a *Spacer* is empty space, striped while designing |
| EL-6 | Date picker | P2 | Raised from P3 for the fifth wave. Shipped: a *Date Picker* element, using the browser's own date input, or date and time with *Pick a time too*. It has a starting date and earliest and latest dates, where “today” means the day the app runs (so past days can't be picked). Blocks read it as the date blocks write dates (`2026-11-15`, or `2026-11-15 14:30`), kept between the earliest and latest; *Set text box value* sets it the same way, and text that isn't a date clears it. *Get text box value* and *When value changes* work with it, and it stays out of List cards like other inputs |
| EL-7 | Icon element | P3 | Shipped: an *Icon* shows one of 25 built-in drawings at any size and colour, with an optional description for screen readers. The picture can follow a variable, which may also hold an emoji |
| EL-8 | More styling: width/height, margins, corner radius, shadow, fonts | P1 | Shipped: a Style section on every element (width, height, space around, rounded corners, shadow, font); sizes in pixels, empty means automatic; the screen's font applies to the whole screen |
| EL-9 | App-wide themes (colours, fonts) | P2 | Shipped: a project can have a `theme` (main colour, background, text colour, font, corners), set under *App theme* in Settings while nothing is selected, with six ready-made themes. It reaches the app as `--app-*` CSS variables; buttons pick a readable label colour, and the panel warns when the text is hard to read on the background. New Texts and Boxes have no colour of their own so they follow it; format version 3 takes the old default grey and white off older files |
| EL-10 | Sizes as a share of the space (%, fill) and blocks that change an element's style while running | P3 | Follow-up to EL-8, which only takes pixel sizes set in the designer |
| EL-11 | Fewer grid columns on narrow screens | P3 | Shipped: a grid's *Phone columns* and a List's *Phone cards per row* apply when the app is narrower than 500px; left empty, nothing changes |
| EL-12 | Reuse a theme in other projects | P3 | Follow-up to EL-9: save a theme of your own next to the ready-made ones, so it can be picked in any project |

## 5. Logic blocks
| ID | Item | Priority | Notes |
| --- | --- | --- | --- |
| LB-1 | Text blocks: uppercase/lowercase, contains, length, split, replace | P1 | Shipped: *Change text*, *Text contains* (contains / starts with / ends with), *Text length*, *Replace text*, *Split text* |
| LB-2 | List blocks: insert at, find, sort, filter, update item | P1 | Shipped: *Find in list*, *Sort list*, *Filter list*, *Join list into text*, *Insert into list*, *Change item in list*. Find, sort, filter and join take an optional record field |
| LB-3 | Records (objects with named fields) as a value type | P1 | Needed for tables and cards. Shipped: the record type, record variables, *Make record*, *Get field*, *Change field* and *Set field of variable* |
| LB-4 | Math extras: round, min/max, remainder | P2 | Shipped: *Math* can also give the remainder of A ÷ B, and the smaller or bigger of two numbers. A new *Round number* block rounds to the nearest, down or up, to whole numbers or up to 10 decimal places. Halves round away from zero, and numbers like 1.005 round as written |
| LB-5 | Date and time blocks | P2 | Shipped: a *Dates & times* group with *Today / now*, *Show date* (such as 15 November 2026, 15/11/2026 or 2:30 PM), *Add to date* (minutes to years; a minus number takes away), *Time between dates* (whole units, minus when the second date comes first), *Compare dates* (before, after, same day) and *Part of date* (year, month, day of the week…). Dates are text, like `2026-11-15` or `2026-11-15 14:30`, so they can be typed, kept in variables and tables, and sorted. They have no time zone: *now* is the clock of the device or server running the app. An empty date means today. A date written another way stops the block with a message saying how to write it. Months and years keep the day, or use the month's last day (31 January + 1 month = 28 February) |
| LB-6 | Custom reusable blocks (functions) | P2 | Shipped: *Define block* names a block and its typed inputs, the steps wired below it are what it does, and *Give back* ends it with an optional result. It’s used from *My blocks* as a step, any number of times, including inside other custom blocks. Value blocks, several results and editing on a page of their own moved to LB-11 |
| LB-7 | Local variables scoped to a single run | P3 | |
| LB-8 | *Repeat while* loop and *Stop loop* | P3 | Shipped: *Repeat while* checks its condition before each round and counts against the step limit, so a loop that never ends is stopped with a message. *Stop loop* ends the innermost loop of any kind |
| LB-9 | More events: key pressed, list item clicked, hover | P2 | Shipped: *When key pressed* (any key, or a common key, letter or digit; it gives the key's name), *When list item clicked* (the item and its position; a button in the card runs its own blocks instead) and *When mouse over* (onto or off an element, with the card's item inside a List). Keys count only in the running app: not shortcuts, and while typing in a text box only Enter and Escape. Phones have no mouse, so *When mouse over* doesn't run there |
| LB-10 | Typed starting values for list items and record fields (numbers, yes/no) | P3 | Shipped: the Variables panel picks *Text*, *Number* or *Yes / No* for a list's items and for each record field, and saves them as that; a value that doesn't fit is warned about. Also fixes Enter not starting a new line in the list box. A list is one kind throughout |
| LB-11 | More for custom blocks | P3 | Split from LB-6: blocks without white arrows (value blocks), several named results, a page per block, offering them in the menu of a dropped wire, and a warning when a block inside reads a value from outside it (it gets nothing today) |

## 6. Run mode and debugging
| ID | Item | Priority | Notes |
| --- | --- | --- | --- |
| RT-1 | Show live values on wires while running | P1 | Shipped: each data wire shows the last value read through it, summed up for lists and records, with the whole value on hover; cleared on Stop |
| RT-2 | Run log panel (which blocks ran, with values) | P2 | Shipped: a Run log under the Logic tab's preview, grouped by event, with each block's inputs and errors; click a line to show its block |
| RT-3 | Step-through debugger with breakpoints | P3 | |
| RT-4 | Cancel pending *Wait* blocks immediately on Stop | P2 | Shipped: Stop ends each pending wait, and a stopped run ends before its next block, without reporting an error. Before, the blocks after a wait still ran once it finished: their changes to the app were ignored, but a *Fetch from API* after a wait still sent its request. Server workflows already cancelled their waits when stopped |
| RT-5 | Navigation history and a *Go back* block | P2 | Shipped: a running app remembers the screens it showed (up to 50), and *Go back* returns to the one before, running its *When screen opens* blocks again. On the first screen it does nothing; screens deleted while the app runs are skipped. On the server it stops with a friendly message, like *Go to screen* |
| RT-6 | Run details for server workflow runs | P3 | The ☁ Server menu lists runs with their errors and messages; also show which blocks ran with their values, like the Run log |
| RT-7 | The browser's Back button in published apps | P3 | Shipped: each screen a published app opens adds a browser history entry, so Back and Forward move between screens, and *Go back* steps the browser back with it. Browsers may skip entries an app added before the visitor touched it |

## 7. AI assistance
| ID | Item | Priority | Notes |
| --- | --- | --- | --- |
| AI-1 | "Describe your app" → generate screens and blocks | P2 | Shipped: *Projects* → *✨ Describe your app* builds a new project with Claude. It needs an account and a server with an API key, with a daily cap per account and in all. Changing an open project is AI-4 |
| AI-2 | "Explain this logic" in plain English | P3 | Shipped: *📖 Explain* on the Logic tab writes out each event's steps with their values, indenting *If* and loop steps, and lists blocks that never run. With a block selected, only the parts with it show. Worked out in the editor from the blocks (`model/explain.ts`), with no AI call |
| AI-3 | Suggested fixes for blocks that show errors | P3 | Shipped: a block's warning offers one-click fixes worked out in the editor (`model/errorFixes.ts`): pick or make the element, variable or screen it needs, name it, or delete a block that can't work where it is. Where there are none, *✨ Ask Claude to fix it* opens *Change this app* (AI-4) with the request filled in. Fixes show on the block, not in its Settings panel |
| AI-4 | Change an open project from a description | P3 | Shipped: *Projects* → *🪄 Change this app* sends an outline of the project, gets back a list of edits, shows them, and applies them as one undo step. It can't remove or rename screens or variables, or change the theme |
| AI-5 | Tables, server and custom blocks from descriptions | P3 | Shipped: both dialogs are offered every block, and can create tables and add columns. The list of changes says what visitors can do with a new table. The address and body of an existing web request block aren't sent. They can't remove or rename tables or columns, or change who sees an existing table |

## 8. Quality and engineering
| ID | Item | Priority | Notes |
| --- | --- | --- | --- |
| QE-1 | Add the browser end-to-end tests (Playwright) to the repo | P1 | `e2e/`, covering every v1 feature |
| QE-2 | GitHub Actions CI: test, type-check, build | P1 | |
| QE-3 | Code-split the bundle (it is currently over 500 kB) | P2 | Shipped: the editor and published apps are loaded separately (`main.tsx`), and the Logic tab with React Flow (`LogicWorkspace.tsx`) is loaded on its own, fetched once the editor is open. The project check uses `zod/mini`. A published app now downloads 349 kB (108 kB gzipped) instead of 727 kB (222 kB); the editor 463 kB before the Logic tab. No chunk is over 500 kB |
| QE-4 | Validate the project file format (e.g. zod) and test migrations | P1 | Shipped: `packages/engine/src/project.ts` holds the format, its version (now 3) with step-by-step upgrades in `MIGRATIONS`, and a zod check with plain messages. The editor checks imported and saved projects; the server checks the graph, variables and tables it runs and deploys. When the format changes, bump `PROJECT_VERSION` and add a step |
| QE-5 | Accessibility pass (keyboard, screen readers, contrast) | P2 | Shipped: `e2e/accessibility.spec.ts` runs axe (WCAG 2.1 A and AA, and best practices) on each tab, the inspector for elements and blocks, the menus, a running app, an empty project and a published app, and fails on any finding. Fixed: text and block colours too light to read (the muted grey, *Run*, variable type chips, block headers, palette category titles), fields in the inspector and on blocks without names, layer rows named differently from what they show, buttons on the design canvas holding other controls, unnamed side panels, missing page headings, and icon-only buttons named only by a `title`. The menus close with Escape and put the keyboard back on their button, and anything the keyboard is on gets one clear ring. Not tested with a screen reader by hand |
| QE-6 | Performance with large graphs and screens | P3 | |
| QE-7 | Export an app as standalone HTML or generated code | P3 | |
| QE-8 | Visual regression screenshots for the editor and templates | P3 | Playwright `toHaveScreenshot` |
| QE-9 | Raise unit test coverage (about 24% today) | P2 | Shipped: unit test line coverage went from 56% to 63%. New tests for the runtime controller (0% → 97%), cloud project sync (48% → 79%), projects saved in the browser (67% → 83%) and the engine's value and action blocks (100%), including a check that every block's sentence works. The model tree was at 97% already. CI now fails if coverage drops below a floor a few points under today's: lines 60%, statements 58%, functions 52%, branches 46% |
| QE-10 | Review React Flow's `hideAttribution` setting | P1 | Shipped: the Logic tab shows React Flow's attribution again, in the bottom-right corner under the minimap. React Flow asks that only Pro subscribers hide it |
| QE-13 | Connect and move blocks without a mouse | P2 | Shipped: a block's Settings has a *Wires* section that lists each of its pins with what it's wired to (each with a Disconnect button) and a list of the pins on other blocks that fit. A selected block moves with the arrow keys (Shift for bigger steps); the move is saved, and a run of key presses is one undo step. In the Layers panel, Alt+arrow keys move the selected element up or down, into the box above it, or out of its box |
| QE-14 | Accessibility checks for the apps people build | P3 | Shipped: a ♿ button on the canvas lists images with no description, fields, buttons and links with nothing for a screen reader to say, and text too faint for its background; picking one selects the element. Fields gained a *Spoken label* setting |
| QE-12 | Find the stray 401 in *a project used by one account is kept from others* | P1 | Shipped: signing out first sends a change still waiting for autosave, then waits for requests already sent (up to 5 seconds) before ending the session. Before, a change made less than a moment before signing out was saved nowhere, and a request answered after the session ended logged the 401 that failed the test |
| QE-11 | Make the end-to-end tests reliable in Firefox and WebKit | P3 | Drag tests are marked `test.fixme` there: pointer drags hang in Firefox automation, and some drops don't register in WebKit. Local headless Firefox on Windows also hit graphics-process crashes and timeouts under parallel load. In WebKit, Ctrl+click selects only one block in the Logic tab, so that copy test is marked `test.fixme` there too, as is pasting into a settings text box, which depends on the system clipboard there and fails on some runs. CI runs Chromium only. |
| QE-15 | Speed up the server's sign-in limit test | P3 | Shipped: the unit tests hash passwords at a cheaper scrypt cost (N = 1024 instead of 16384), set in `apps/server/src/testSetup.ts`. `auth.test.ts` still checks the real cost, and that a password is checked at the cost it was stored with. The sign-in limit test went from about 1.3 s to 0.16 s, and the server's unit tests from about 45 s to 15 s. The server itself, and the end-to-end tests, use the real cost |
| QE-16 | Give the first page load more time in end-to-end tests | P2 | Shipped: `AppPage.goto()` and `reload()` wait up to 15 seconds for the editor, instead of the 5 seconds other checks get. The dev server used locally sends every module on its own, so on a busy machine full runs failed with page-load timeouts. Other checks are unchanged |
