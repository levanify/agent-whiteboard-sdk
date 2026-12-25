# Security

## Reporting a problem

Please do not open a public issue. Use
[GitHub's private report form](https://github.com/levanify/agent-whiteboard-sdk/security/advisories/new).
Say what an attacker could do and the steps to show it.

Test against a server of your own, never someone else's.

## Supported version

Only the newest release, and `main`.

## What we want to hear about

- Reading or changing a board without the role for it
- An agent doing more than its person can, or an agent that may only read changing anything
- Getting round sharing or same-origin checks. Signing in, invitations and accounts are in
  [Agent Access](https://github.com/levanify/agent-access-sdk)
- A board, picture or name that runs script in someone's browser
- A small request that exhausts the server

## What we already know

- **An agent may be misled by text on a board.** Let agents that read other people's boards
  only read.
- **Whoever runs the server can read everything in it.**
- **Somebody who loses an account or leaves an organization can go on for about a minute.** Taking a
  board from them on the board itself works at once.
