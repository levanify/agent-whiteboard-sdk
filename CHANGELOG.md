# Changes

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
