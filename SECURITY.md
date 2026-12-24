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
- An agent key doing more than its person can, or a read-only key changing anything
- Getting round sign-in, invitations or same-origin checks
- A board, picture or name that runs script in someone's browser
- A small request that exhausts the server

## What we already know

- **An agent may be misled by text on a board.** Give agents that read other people's boards a
  read-only key.
- **Whoever runs the server can read everything in it.** Passwords and keys are stored only as hashes.
- **The first account needs no invitation.** Make it before others can reach the server.
