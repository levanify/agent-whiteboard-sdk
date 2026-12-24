# @agent-whiteboard/react

The board editor as a React component, and the live connection to a server.

```tsx
import { BoardEditor, loadBoardFonts, MemoryBoard } from '@agent-whiteboard/react'
import '@agent-whiteboard/react/editor.css'

const fonts = await loadBoardFonts() // served at /fonts, from packages/engine/fonts
const board = new MemoryBoard()

export const Whiteboard = () => <BoardEditor host={board} fonts={fonts} />
```

`MemoryBoard` needs no server. `LiveBoard` connects to one, and goes on working without a
connection. `StillBoard` shows a board as it was.

[All props and hosts](../../docs/developers.md#the-editor) ·
[What people can do with it](../../docs/using-a-board.md)
