# Changes

## 0.9.1 (1 January 2027)

One repair, for programs that serve Whiteboard themselves with `createWhiteboard`. If you only run the server, nothing
changes for you.

**To upgrade:** start this version with the same database. To go back, start 0.9.0 with it.

**What is better**

- A change that `close()` cuts off gets an answer that is true: the code `stopped`, with "The server stopped before this was
  done. It may have been saved." Look at the board before you send it again. In 0.9.0 it could say "Try again soon", or no
  answer came at all while the storage was silent. Over MCP the agent gets this as the result of its call.
- The log has a line for each request that was cut off, with its method and route.

**Known limits**

- `close()` can take ten seconds if a request cannot be stopped, for example because the database or the bucket does not
  answer. In 0.9.0 it was eight in such a case. `createWhiteboard` has no setting for it, so give your program more than ten
  seconds before something kills it.
- All the other limits of 0.9.0 are the same.

## 0.9.0 (1 January 2027)

Agent Whiteboard is written anew with Effect. The tools, the addresses, the pages and the database are the same.

**To upgrade:** update Agent Access to 0.5.1 first if you have a server of it, because it repairs a security fault. This
version brings the part of that repair that belongs in a product. Make a backup, as before every upgrade, and start this
version with the same database. To go back, start 0.8.0 with the same database.

**What can break if you run the server**

- An empty `HOST` used to open the server to the whole network. It counts as not set now, so the server is only on
  `127.0.0.1`. To open it, set `HOST` to `0.0.0.0`.
- An empty `DATABASE` counts as not set too. The boards were in the folder in which the server was started. If you had it
  so, set `DATABASE` to that folder.
- A stop can take longer. The server answers what it has begun and then ends: at once if nobody waits, and after about five
  seconds if somebody sent half a request or no longer reads. What a database that is stuck has not saved after 16 seconds
  is given up, and the server ends with code 1. Whoever waits for it hears `stopped`, never that it was saved. Give the
  server 20 seconds before you kill it. `compose.yaml` gives it 30.
- The files of the page are read once, when the server starts. After `pnpm build`, restart a server that is running. One
  that was started before the first build has no page until then. Version 0.8.0 read them from the disk each time.

**What can break in programs of your own**

- `app` from `createWhiteboard` has only `fetch` and `request`, and is no longer a Hono app with `use`, `get` and `routes`.
  If you added pages or routes to it, put your own server in front and give it the rest:
  `yours.all('*', (c) => app.fetch(c.req.raw))`.
- What the engine offers to check data, such as `Change`, `LiveEvent` and `SentChange`, are schemas of Effect and no longer
  of Zod. In place of `Change.parse(data)` write `mustBe(Change, data)`, and in place of `Change.safeParse(data)` write
  `ifReads(Change, data)`, which gives nothing for data that does not fit. `mustBe` throws `NotReadable`, and no
  `ZodError`. Lists in a `BoardEdit` are readonly. If your program uses Effect too, take exactly `4.2.3`.
- An address with a fixed part in codes, such as `/%61pi/boards`, is not found, and one with a broken `%` in place of a
  version gives 404 and no longer 400. IDs in codes work as before.
- Over MCP, JSON that is no message of the protocol, such as an empty list, gives 406 if the request does not accept both
  JSON and events. It was 400 or 415. Two messages with the same `id` get two answers. Two errors have the same code with
  shorter words, and a question with an `id` such as 1.5 is refused with the id `null`.
- Files of the page are always sent whole. A `Range` in a request for one is not heard any more.

**What is better**

- **Something you changed without a connection is no longer lost.** It could be, with the message that you yourself
  "changed this in the meantime". It happened when the change before it was already saved but the answer never reached the
  browser, and you then opened the board once more without a connection. All of it is saved now, also what an open page or
  version 0.8.0 still holds in the browser. What somebody else changed in the meantime is refused as before.
- While two servers work on one database, as during an update, a window no longer misses a change when somebody opens the
  board at that moment.
- Somebody who signs out while they are being signed in is out at once. This needs Agent Access 0.5.1.
- When the database or the bucket cannot be reached, the answer is 503 and no longer 500.
- A setting that is wrong is named when the server starts.
- A program that uses `createWhiteboard` and never calls `close` ends by itself once it has nothing left to do.
- New for programs with Effect: `@agent-whiteboard/server/effect` has the server as services.

**Known limits**

- It costs more than 0.8.0: a small request takes 1.3 to 2.7 times the processor time, at most about three
  milliseconds more, and the main script of the page grew from 310 to 332 kB compressed.
- A program that builds a runtime of its own from `@agent-whiteboard/server/effect` has to close it. Otherwise its timers
  keep the program alive.
- In a program that serves Whiteboard itself: if a change takes longer than eight seconds after `close()` was called,
  whoever sent it reads "Try again soon", although it may have been saved. Look at the board before you send it again.
- As in 0.8.0, one process at a time does the work on a database. A second one beside it can show an older state of a board.
- Not tested: a bucket of a real S3 service, the text inside exported PDF and PowerPoint files, and a database file of 0.7.
  One of 0.6 was moved in a test.
- Before you go back to 0.8.0, open the boards once with a connection, so that nothing waits in a browser any more. Nobody
  has tried whether 0.8.0 reads changes that a browser kept under 0.9.0.

## 0.8.0

**Boards are kept in Postgres now, and no longer in a SQLite file.** The database is built in, so there is nothing to
install. Or set `DATABASE_URL`, and it is on a server of yours. [Where the boards are
kept](docs/running-a-server.md#where-the-boards-are-kept) has all the settings.

**Before you update.** Stop the server and copy the database file, with the files `-wal` and `-shm` beside it. Then start
the new version as before. Your boards, with their history and all that belongs to them, move by themselves at the first
start: from `whiteboard.db` to the folder `whiteboard.db.postgres` beside it. The old file stays as it was. To move to a
server, set `DATABASE_URL` and give the old file in `SQLITE_FILE`.

- New settings: `DATABASE_URL`, `DATABASE_POOL`, `SQLITE_FILE`, and `S3_BUCKET` with its keys, to keep the contents of
  boards in a bucket.
- A backup of the built-in database is a copy of its folder while the server is stopped. On a server, use `pg_dump`.
- Still one process for a database. The built-in one cannot be opened by a second process at all.
- The whole of a large board is saved in the background now, so it holds up others less.
- Fixed: somebody who had just stopped being an owner could still finish a change of who has the board.
- An agent that meets a fault of the server over MCP gets `Something went wrong here. Try again`, as over HTTP. What
  went wrong is in the log of the server.
- For those who embed the server: `createWhiteboard` gives a promise. `database` is `postgres://…`, a folder or
  `memory:`, and the file of an earlier version still works. New are `pool`, `sqliteFile` and `bucket`.

## 0.7.0

- Fixed: on a server, a board could not be moved to the trash or brought back from the page. "Something went wrong here"
  came instead. The same was true of everything else that a page asks for without sending text with it.
- Fixed: `remove_hidden_part` that is sent again with the same `changeId` gets the first answer again, as it promises.
- Fixed: the label of a line that turns no longer lies on the frame beside it when the gap between the frames has room.
- Fixed: private notes of others were lost when somebody revealed them while Agent Access could not be reached. The
  reveal is refused then, with 502 and the reason `upstream`, and the notes stay private until it works.
- Fixed: with people from an app of your own, private notes were lost when their writer had left before the reveal. They
  are revealed now if the board is still shared with what let the writer in.
- A reveal deletes no note that it did not put on the board. The note of somebody who may no longer write stays hidden,
  and is back while private notes are on if they are let in again.
- The database gets two new columns when the server starts. An older version cannot open it after that, so copy it first.
- Fixed: an undo of several steps that was refused changed which frame is in front, until the server started again.
- The board panel for chats comes from here now, and `read_board` opens it. Agent Kit no longer has a copy.
- Agent Access 0.3 hears what agents did: which action, on which board and how it ended. It never hears what somebody
  wrote.
- An agent that sends wrong input over MCP gets `Refused (invalid): ...` with the reason, as over HTTP.
- For those who embed the server: it needs Node 26, and `close()` gives a promise. Wait for it, so that Agent Access
  hears of the last actions.
- `phraseWith` takes the links and buttons that go into a sentence.

## 0.3.0

**Agent Whiteboard no longer has accounts of its own.** Who people are now comes from Agent Access, from your
own app, or from one owner key. [Set up Agent Access](README.md#set-up-agent-access) goes through it step by step.

- Share a board with a group or with everybody in the organization, and not only with single people.
- Agents sign in by themselves and ask what they may do. Each one can be removed on its own.
- Gone: passwords, sign-up, invitation links, agent keys, and the routes `/api/sign-…`, `/api/keys`,
  `/api/invites` and `/api/boards/:id/members`.
- A database of version 0.2 or older does not open. Save its boards as files first, and open them again.
- Fixed: `pnpm dev` started again and again.

## 0.2.0

The board now does most of what people know from other whiteboards, and agents can do it too.

**Before you update.** Stop the server and copy the database, with the files `-wal` and `-shm` beside it.
Version 0.1.1 cannot open it afterwards. Then reload the pages that are open. Boards, accounts, keys, versions
and comments stay.

**On the board**

- More than 150 shapes with a search, plain text, titled sections, code, link cards, formulas in LaTeX. Turn one
  kind of shape into another, flip, crop pictures.
- Straight, curved and elbow lines that can stand alone, with bends, several labels, many heads and moving dots.
- Several things at once: box and lasso, groups, align, copy and paste, copy the style, lay out, snap, lock.
- Tables that you write in on the board, with formulas, sorting, filters, merged cells and looks. Eleven kinds of
  charts from them.
- Kanbans, cards, swimlanes, schedules with links, mind maps that fold and grow to any side.
- Styles within a text, lists, fonts, tags, reactions, themes, a background, dark mode.
- Pen, marker, highlighter, eraser, and rough shapes that become tidy.
- Find and replace, a map, an outline, `Ctrl K` for every action, and keys for all of it. Phones and tablets.
- The editor in English, German, French, Spanish, Japanese and Chinese. A machine translated it.

**Together**

- Pointers, following somebody, asking everybody to look, a laser, a timer, votes, private notes.
- Comments on frames, lines and places, with mentions, reactions and what is new.
- Presenting with speaker notes, and 17 templates.
- Folders, stars, a trash, and a search through all boards. Named versions that you can compare and restore.
- Going on without a connection.

**Files**

- In: PDF, PowerPoint, Word, Excel, CSV, Excalidraw, Mermaid, SVG and other pictures.
- Out: PDF, PowerPoint, JPEG, CSV, all texts, and a board file, besides PNG and SVG. Printing.

**Agents and programs**

- 45 actions and more than 100 edits, the same over MCP and HTTP. An agent can look at a picture of the board, check it
  for faults, and lay it out. [All of them](docs/agents.md)
- `export_svg` is only at `/v1` now. Over MCP use `export_file`.
- `BoardEditor` has a handle, and you can leave parts of it out. [For developers](docs/developers.md)

**What looks different on boards you have**

- Lines end at the outline of a shape, not at the box around it. Several lines at one side stand apart.
- On a board with sections and without slides of its own, presenting shows only the sections.

## 0.1.1

Security fixes. Update if anyone else can reach your server. Boards, accounts and keys stay as they are.

- Somebody who was taken off a board could get back in with an older invitation they had not used, with the role
  it gave, even owner. Changing or ending somebody's access now also ends their open invitation to that board.
  If you removed somebody before this update, check that they are not on the board again.
- A window that was already open kept receiving changes after its person had signed out, as long as the board
  was busy.
- An editor could put somebody else's name on a note by sending changes that the editor does not make.
- A viewer could fill the server's memory by opening live connections and not reading them.
- A board had no limit to its size. It now holds at most 200 MB. A board above that still opens and can get smaller.
- A key for reading only could upload pictures.
- With the ID of somebody else's window, a change could skip the check for what they had changed meanwhile.
- Without an account, one could send large requests and make the server hash passwords.

Also fixed: an editor could not delete a sticky note of somebody else in the browser.

## 0.1.0

The first version.
