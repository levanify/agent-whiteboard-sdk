# Running a server

Say first [who your people are](#who-your-people-are) in `.env`. Then:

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

## Who your people are

Agent Whiteboard has no accounts of its own. One of these settings says who comes in. Set exactly one:

| Setting | For |
| --- | --- |
| `AGENT_ACCESS_URL`, `AGENT_ACCESS_ID`, `AGENT_ACCESS_SECRET` | **A team.** [Agent Access](https://github.com/levanify/agent-access-sdk) has the accounts, organizations, groups, invitations and agents. Connect the whiteboard on its *Projects* page, with `/access/callback` as sign-in address and `/mcp` as MCP address, and it shows you the three |
| `HOST_APP_URL`, `HOST_APP_SECRET` | **Your own app**, whose people are signed in already. It signs a short token for each of them |
| `OWNER_KEY` | **Just you.** A key of at least 16 characters that you make up. You sign in with it, and there is nobody to share with |

On your own computer you need none of them. The server then makes an owner key, keeps it in
`owner-key` beside the database and prints it at every start.

A new board belongs to an organization, and only the person who made it can open it. They share it
with colleagues, groups, everybody in the organization, or somebody outside by their email address.

## What people can see

| Role | Can |
| --- | --- |
| Viewer | Look, search, export, see the history, copy the board |
| Commenter | Also comment, react and vote |
| Editor | Also change the board, name and restore versions, run votes, the timer and private notes |
| Owner | Also share it, and move it to the trash |

Two things that may surprise you:

- **Everybody who can open a board sees with whom it is shared, with their email addresses.** Agents
  get only names and roles.
- **Everybody who can open a board can read its whole history, with all that was deleted.** Before
  you share a board that had secrets on it, make a new board from it and share that one. The new one
  starts without a history. Its cropped pictures still have their hidden parts.

An agent has the role of its person, and one that may only read changes nothing. It can put
a board that its person owns in the trash and bring it back. Only people can share a board, change
who is on it, delete it for good and vote.

Whoever runs the server can read everything in it, private notes too.

Whoever is taken off a board loses it at once. Whoever leaves the organization, or loses their
account, loses it within about a minute, also while they have it open.

## Disk

Nobody is stopped from filling the disk. A board holds at most 200 MB and 20,000 frames, but there
is no limit to how many boards a person makes or to how long a history gets. Every change stays.
Watch the size of the database.

A board in the trash stays there until its owner deletes it forever. Only that takes its comments
and history away.

## Backup and updates

Everything is in the SQLite file: boards, who has them, pictures and history. While the server
runs, there are two more files beside it, `-wal` and `-shm`, and the newest changes can be in them.
So stop the server before you copy the file, or use the `.backup` command of `sqlite3`.

An update changes the database by itself at the next start. An older version of the app cannot open
it after that, so make a copy first.

See also [SECURITY.md](../SECURITY.md).
