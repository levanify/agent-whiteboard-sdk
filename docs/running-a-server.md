# Running a server

```sh
docker compose up --detach
```

Or without Docker: `pnpm install`, `pnpm build`, and then `node app/src/main.ts`.

| Setting | |
| --- | --- |
| `ORIGIN` | The address people open, such as `https://boards.example.com`. It must be the very same, or nobody can sign in |
| `PORT`, `HOST` | Where it listens. 4400 and 127.0.0.1, or 0.0.0.0 in Docker |
| `DATABASE` | The SQLite file. `.local/whiteboard.db`, or `/data/whiteboard.db` in Docker |

Put a proxy that ends TLS in front. `GET /healthz` says `ok`. Run one server for a database, not
more.

## Accounts

**Make the first account before anyone else can reach the server.** It needs no invitation. All
later ones do.

To invite somebody, an owner of a board presses "Share" and gives an email address. If that address
has an account, the person can open the board at once. If not, you get a link to send them. The
server sends no email. The link works once, for that address, for 14 days.

"Share" lists the invitations that nobody has used yet. Only owners see them. "Take back" makes the
link stop working. If you invite the same address to the same board again, only the new link works.

Ten wrong passwords for an address lock it for 15 minutes, also for the right password. Anyone who
knows the address can cause this. A restart of the server ends it. People who are signed in already
are not affected.

There is no way to reset a password yet.

## What people can see

| Role | Can |
| --- | --- |
| Viewer | Look, search, export, see the history, copy the board |
| Commenter | Also comment, react and vote |
| Editor | Also change the board, name and restore versions, run votes, the timer and private notes |
| Owner | Also share it, and move it to the trash |

Two things that may surprise you:

- **Everybody who can open a board sees the names and email addresses of all its members.** Agents
  get only names and roles.
- **Everybody who can open a board can read its whole history, with all that was deleted.** Before
  you share a board that had secrets on it, make a new board from it and share that one. The new one
  starts without a history. Its cropped pictures still have their hidden parts.

An agent has the role of its person, and with a key for reading only it changes nothing. It can put
a board that its person owns in the trash and bring it back. Only people can share a board, change
who is on it, delete it for good and vote.

Whoever runs the server can read everything in it, private notes too. Passwords and keys are stored
only as hashes.

## Disk

Nobody is stopped from filling the disk. A board holds at most 200 MB and 20,000 frames, but there
is no limit to how many boards a person makes or to how long a history gets. Every change stays.
Watch the size of the database.

A board in the trash stays there until its owner deletes it forever. Only that takes its comments
and history away.

## Backup and updates

Everything is in the SQLite file: boards, accounts, keys, pictures and history. While the server
runs, there are two more files beside it, `-wal` and `-shm`, and the newest changes can be in them.
So stop the server before you copy the file, or use the `.backup` command of `sqlite3`.

An update changes the database by itself at the next start. An older version of the app cannot open
it after that, so make a copy first.

See also [SECURITY.md](../SECURITY.md).
