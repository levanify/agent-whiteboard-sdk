/** What the reader of texts cannot see from the code alone. When it asks for a text that no person reads, say so here. */

/** Attributes that nobody reads. In every other one, words are a text. */
export const quietAttributes =
  /^(className|d|rel|sandbox|transform|style|type|href|id|key|ref|role|name|allow|look|kind|icon|data-.*|aria-(controls|labelledby|describedby|activedescendant|live|current|autocomplete))$/
/** Properties of objects that nobody reads. */
export const quietProperties =
  /^(_tag|id|keys|key|part|group|family|font|fontFamily|transform|transformOrigin|translate|background\w*|clipPath|inset|padding|width|height|outline\w*|boxShadow|Content-Type|text\/\w+|preset|kind|mode)$/
/** Templates that make something for the program: a transform, an address, HTML, a name for a thing. */
export const quietTemplates = /\w\(\{|="|^[a-z]+:|_\{|^\{\w+\}-/
/** Functions whose words are for the program: names of keys, kinds of data, places on the page. */
export const quietCalls =
  /(^|\.)(includes|startsWith|endsWith|closest|matches|querySelector|querySelectorAll|addEventListener|removeEventListener|getAttribute|setAttribute|get|has|createElement|replace|replaceAll|split|join|test|exec|focusOn|matchMedia|setProperty|fetch|CSS|Set|URL|RegExp|TypeError|String\.raw|neverHappens|getData|setData|indexOf)$/
/**
 * Functions that store the name of a change on the board, with the place of that name among what they are given. The
 * history keeps it in English. A screen reader hears it in the language of the person, so each language has it too.
 */
export const storing: Readonly<Record<string, readonly number[]>> = {
  send: [1],
  set: [1, 2],
  change: [1, 2],
  one: [1],
  own: [1, 2],
  put: [1, 2],
  make: [1],
  insert: [1, 2],
  field: [2],
  number: [2],
  refuse: [1],
  'board.insert': [1],
  action: [],
  'this.edit': [1],
  'this.#put': [1, 2],
  edit: [1],
  onChange: [1],
  style: [1],
  readied: [1],
}
/**
 * Texts that go through `nameIn` where they are shown, or that are stored on the board and are heard through it. They
 * need a word in each language, and no `phrase` around them.
 */
export const namedLater: Readonly<Record<string, RegExp>> = {
  'editor/work-actions.ts': /./,
  'editor/dropping.ts': /^Move /,
  'editor/line-handles.tsx': /^(Move the end of a line|Move a label|Move a line|Bend a line)$/,
  'editor/line-style.tsx': /^Style (a line|lines)$/,
  'editor/line-tool.tsx': /^Draw a/,
  'editor/connector-controls.tsx': /^(Reconnect|Connect) frames$/,
  'editor/mind-map.tsx': /^(Change|Add) branch$/,
  'editor/branch-model.ts': /^((Change|Add) branch|Delete a branch)$/,
  'editor/diagram-model.ts': /^(Import|Insert) diagram$/,
  'editor/editor-acts.ts': /^Delete (connector|frame)$/,
  'editor/table-pull.ts': /^(Change (column width|row height)|Move (column|row))$/,
  // The parts of the list of actions. Each action says which one it is in.
  'editor/shortcuts.tsx': /^(Tools|Edit|Arrange|Connect|View)$/,
  'editor/sections.tsx': /^Arrange$/,
  'editor/cell-look.tsx': /^(First column as names|Last row as totals|Stripes)$/,
  'editor/background-controls.tsx': /^(Usual|Plain|Dots|Lines|Squares)$/,
  'editor/steps.ts': /^(Box|Table|Schedule|Swimlanes|Main topic|Card|Kanban|Chart)$/,
  'editor/chosen.ts': /./,
  'react/src/still-board.ts': /^This is an earlier/,
  'react/src/live-board.ts': /^(This board is no longer open here|The server refused this change)$/,
  'page/import-work.ts': /^Import (slides|a table|a document)$/,
}
/** Functions of one file whose words go through `nameIn` in it. */
export const namedCalls: Readonly<Record<string, RegExp>> = {
  'editor/board-actions.ts': /^(order|arrange|flip|take|make|insert|turnInto|size)$/,
}
/** Words that are the same everywhere, or that go onto the board or to the server as they are. */
export const sameEverywhere: Readonly<Record<string, readonly string[] | 'all'>> = {
  'controls/colour-name.ts': 'all',
  'controls/hooks/keep-focus.ts': 'all',
  'editor/room.ts': 'all',
  'editor/on-canvas.ts': 'all',
  'editor/drawn-line.tsx': 'all',
  // What a person who comes from another whiteboard may type, and it is shown nowhere.
  'editor/palette.tsx': [
    'distribute spread horizontal',
    'distribute spread vertical',
    'arrange clean up auto layout',
    'center horizontal',
    'center vertical',
    'shape rectangle square',
    'pen pencil freehand',
    'eraser rubber',
    'zoom to fit all screen',
    'minimap overview',
    'layers list',
    'layer order',
    'format painter',
    'copy clone',
    'share url',
    'image photo',
    'gantt timeline',
  ],
  // What is put on the board, for everybody who looks at it.
  'editor/steps.ts': [
    'New card',
    'Kanban',
    'Numbers',
    'Plan and actual',
    'First task',
    'Second task',
    'First branch',
    'Jan',
    'Feb',
    'Mar',
    'Apr',
    'Month',
    'Lane {n}',
    'Plan',
    'Actual',
    'Name',
    'Amount',
    'Remark',
  ],
  'editor/work-actions.ts': ['New card', 'New column', 'New task', 'Column {columns}', 'Lane {lanes}'],
  'editor/background-controls.tsx': ['Background: {value}', 'Background: {says}'],
  'editor/sections.tsx': ['Make it {proportions}'],
  'editor/toolbar.tsx': ['add code'],
  'editor/table-editor.tsx': ['Column {columns}'],
  'editor/table-tools.tsx': ['Column {columns}'],
  'editor/own-theme.tsx': ['My colours', 'Abc'],
  'editor/find-bar.tsx': ['Aa', 'Replace "{text}"'],
  'editor/clipboard.ts': ['Picture'],
  'react/src/memory-board.ts': ['Me', 'Board'],
  'page/pdf-pages.ts': ['{called}, page {number}'],
  'page/import-work.ts': ['Table'],
  // Names of changes with something of this board in them.
  'editor/board-editor.tsx': ['Connect it to {called}', 'Make {count} notes'],
  'editor/editor-acts.ts': ['Add {kind}', 'Delete {size} things'],
  // Where the focus goes.
  'editor/part-updates.ts': ['.ao-themes button', '.ao-panel .ao-writing textarea'],
  'editor/gallery.tsx': ['Add {title}'],
  'editor/themes.tsx': ['Theme: {name}'],
  'editor/on-frame.tsx': ['React with {emoji}@', 'Take back {emoji}@'],
  // For the program, and faults of the program.
  'react/src/outbox.ts': ['?as={me}'],
  'editor/placing.ts': ['Nothing was made for {id}'],
  'editor/news.ts': ['agent {name}'],
  // Code, names of products and addresses.
  'editor/diagrams.tsx': [
    'flowchart LR, TB or TD',
    'flowchart LR; A[Draft] --> B{Ready}',
    'classDiagram; Base <|-- Child',
    'Mermaid',
  ],
  'editor/links.tsx': ['https://example.com'],
  'editor/shortcuts.tsx': ['Delete'],
  'editor/writing.tsx': ['https://', '.ao-board-writing a'],
  'editor/style-controls.tsx': ['Courier New', 'Arial', '{width} px'],
  'editor/writing-look.ts': ['Courier New', 'safe end', 'safe center'],
  'page/agent-keys.tsx': [
    'Claude Code',
    'claude mcp add --transport http agent-whiteboard {address}',
    '{command} --header "Authorization: Bearer {key}"',
  ],
  'page/main.tsx': ['The page has no place for the app'],
  'editor/board-actions.ts': ['add {preset}'],
  'editor/line-handles.tsx': ['leg {index}', 'bend {index}'],
  'page/open-board-file.tsx': ['{boardFileEnd},.json'],
  'page/import-dialog.tsx': ['.pdf,.pptx,.xlsx,.docx,.excalidraw,.json,.csv,.tsv,.txt,{boardFileEnd},{pictureKinds}'],
  'react/src/live-board.ts': ['{value}{value2}?as={id}'],
  'page/app.tsx': ['Agent Whiteboard'],
  'page/board-page.tsx': ['Agent Whiteboard'],
  'page/home.tsx': ['Agent Whiteboard'],
  'page/kept-boards.tsx': ['Agent Whiteboard'],
  'page/door.tsx': ['Agent Whiteboard'],
  'page/export-dialog.tsx': ['PowerPoint'],
}
