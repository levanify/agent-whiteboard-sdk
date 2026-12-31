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
| `DATABASE_URL`, … | [Where the boards are kept](#where-the-boards-are-kept). Without any, in a database that is built in |

Put a proxy that ends TLS in front. `GET /healthz` says `ok`.

**Run one process for a database, not more.** Open boards are held in its memory, and people see each
other's changes through it. When a new version takes over from the old one, both can run for a
moment: no change is lost, but what happens on one reaches people on the other up to ten seconds later.

## Where the boards are kept

Everything is in one Postgres database. It is built in, or on a server of yours:

| Setting | |
| --- | --- |
| `DATABASE_URL` | A Postgres server, such as `postgres://user:password@host/whiteboard`. The login owns the database and needs no other rights. Tested with Postgres 18 |
| `DATABASE_POOL` | The most connections to that server at once. 5 if not set |
| `SQLITE_FILE` | The SQLite file of version 0.7 or earlier, to fill a new, empty database on a server from |
| `DATABASE` | Without `DATABASE_URL`: the folder of the database that is built in. `.local/whiteboard.db`, or `/data/whiteboard.db` in Docker |
| `S3_BUCKET`, `S3_ENDPOINT`, `S3_REGION`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` | A bucket for the contents of boards. Without one, they are in the database too |

The database that is built in is for one server and one team. Without boards open, it needs about
120 MB of memory more than a server elsewhere. It needs about 600 MB for a moment when it is made at the first start,
and over 1 GB when a board has a hundred megabytes of pictures.

Each change is saved before anybody is told of it, as a small row. The whole board is saved about
every 50 changes, in the background and one board at a time. With a bucket, that is what goes there. Pictures
that somebody has just placed also stay in the database, in the history of the board.

## Who your people are

Agent Whiteboard has no accounts of its own. One of these settings says who comes in. Set exactly one:

| Setting | For |
| --- | --- |
| `AGENT_ACCESS_URL`, `AGENT_ACCESS_ID`, `AGENT_ACCESS_SECRET` | **A team.** [Agent Access](https://github.com/levanify/agent-access-sdk) has the accounts, organizations, groups, invitations and agents. [Set it up](../README.md#set-up-agent-access) step by step |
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
Watch the size of the database. On a server, `pg_database_size` says it.

A board in the trash stays there until its owner deletes it forever. Only that takes its comments
and history away.

## Backup and updates

Everything is in the database: boards, who has them, pictures and history.

- **On a server**, use `pg_dump` or the backups of whoever runs it. With a bucket, copy the bucket too.
  An object that nothing uses any more is deleted a day later, so both copies fit together if you make
  them on the same day.
- **Built in**, stop the server and copy the folder. A copy that is made while it runs can be broken.
  No other process can open the folder while the server runs.

An update changes the database by itself at the next start. An older version of the app cannot open
it after that, so make a copy first.

## From version 0.7 or earlier

Those kept everything in a SQLite file. It moves to Postgres by itself, once, at the first start:

- **Without any new setting**, it goes into a folder beside the file, such as `whiteboard.db.postgres`.
  Leave `DATABASE` as it is.
- **To a server**, set `DATABASE_URL` to an empty database and `SQLITE_FILE` to the file. In Docker that is
  `/data/whiteboard.db`. Nothing happens if the database has boards already.

The file is only read, and stays as it was. So you can go back to the old version, without what was
changed since. Every row is compared after it has moved. If one is not the same, the server stops and says
so, and the next start tries again. You can delete the file when all is well. For a moment, the move needs as much
free disk as the file has, twice.

See also [SECURITY.md](../SECURITY.md).
