import {
  atLeast,
  type BoardReader,
  type Connector,
  type FileView,
  framesOf,
  isConvertible,
  type Preset,
  shapeKinds,
} from '@agent-whiteboard/engine'
import { nameIn, perLanguage, phrase } from '../language/phrase.ts'
import type { Action, ActionId } from './actions.ts'
import { endOf, walked } from './along.ts'
import {
  grouping,
  hiding,
  lettering,
  locking,
  ordering,
  sizing,
  tidying,
  ungrouping,
  unitsOf,
  type Way,
} from './changes.ts'
import {
  type Chosen,
  everything,
  groupMates,
  isTurnable,
  others,
  type Picked,
  resizableOf,
  seatedIn,
} from './chosen.ts'
import type { Controls, WorldFrame } from './frame-properties.tsx'
import { findKeys } from './keys.ts'
import { layoutActions } from './lay-out.tsx'
import { sectionActions } from './sections.tsx'
import { type Form, type Kind, type Side, sideNames } from './steps.ts'
import type { Tool } from './tools.ts'

interface Board extends Controls {
  readonly view: FileView<BoardReader>
  readonly frames: readonly WorldFrame[]
  readonly edges: readonly Connector[]
  readonly blocked: ReadonlySet<string>
  readonly chosen: Chosen
  readonly picked: Picked
  readonly tool: Tool
  /** The tool stays out after it was used. */
  readonly keepsTool: boolean
  readonly grid: boolean
  readonly panel: boolean
  /** What only the chosen thing can do. */
  readonly work?: readonly Action[]
  /** Cells of a table are chosen, which cut, copy and paste are for. */
  readonly hasCells?: boolean
  readonly showsMap: boolean
  /** Each press adds to the choice, for fingers, which have no Shift. */
  readonly adds: boolean
}
export interface Doing {
  readonly choose: (chosen: Chosen) => void
  readonly setTool: (tool: Tool) => void
  readonly keepTool: (keeps: boolean) => void
  /** Puts it in the middle, or beside what is there. */
  readonly add: (kind: Kind) => void
  readonly clipboard: (what: 'cut' | 'copy' | 'paste') => void
  /** Not there while there is no style to copy or to paste. */
  readonly copyStyle: (() => void) | undefined
  readonly pasteStyle: (() => void) | undefined
  readonly duplicate: () => void
  readonly remove: () => void
  readonly write: () => void
  /** Crops the chosen picture, on the board itself. */
  readonly crop: () => void
  /** Writes one more label on the chosen line. */
  readonly addLabel: () => void
  readonly turnLine: () => void
  /** Lets a person choose a frame to connect this one to, by its name. */
  readonly connect: (from: WorldFrame) => void
  /** Goes to a line of the chosen frame. With several of them a person chooses one by its name. */
  readonly goToLine: (lines: readonly Connector[]) => void
  readonly comment: () => void
  readonly step: (way: 'undo' | 'redo') => void
  readonly scale: (factor: number) => void
  readonly resetZoom: () => void
  readonly fit: () => void
  /** Not there in a browser that cannot do it. */
  readonly fullScreen: (() => void) | undefined
  readonly zoomToChosen: () => void
  readonly setGrid: (grid: boolean) => void
  readonly showShortcuts: () => void
  readonly showPalette: () => void
  readonly present: () => void
  readonly togglePanel: () => void
  readonly openForm: (form: Form) => void
  readonly addPicture: () => void
  /** Adds a connected frame on one side of the chosen one. */
  readonly grow: (from: WorldFrame, side: Side) => void
  readonly goTo: (frame: WorldFrame) => void
  /** Not there where a board has no address of its own. */
  readonly copyLink: ((id: string) => void) | undefined
  readonly find: () => void
  readonly openTemplates: () => void
  readonly showOutline: () => void
  readonly showThemes: () => void
  readonly turnMap: () => void
  readonly chooseMore: () => void
}

const ways = perLanguage(() => ({
  left: {
    walk: phrase('Go along a line on the left'),
    grow: phrase('Add a connected frame on the left'),
    key: 'ArrowLeft',
  },
  right: {
    walk: phrase('Go along a line on the right'),
    grow: phrase('Add a connected frame on the right'),
    key: 'ArrowRight',
  },
  top: { walk: phrase('Go along a line above'), grow: phrase('Add a connected frame above'), key: 'ArrowUp' },
  bottom: { walk: phrase('Go along a line below'), grow: phrase('Add a connected frame below'), key: 'ArrowDown' },
}))
const linked = (edge: Connector): readonly string[] => framesOf(edge)
/** These are in the list already. A rectangle is the box. */
const hasOwnKey: ReadonlySet<Preset> = new Set(['rect', 'note', 'text', 'ellipse', 'diamond', 'section'])

interface Made {
  readonly key?: string
  readonly icon?: NonNullable<Action['icon']>
}
/** All that can be done now. What the person may not do at all is left out, what makes no sense yet is off. */
export function boardActions(board: Board, doing: Doing): readonly Action[] {
  const { can, send, view, frames, edges, blocked, chosen, picked, tool } = board,
    { roots, lines } = picked
  const { clipboard } = doing
  const free = roots.filter((frame) => !frame.locked && !blocked.has(frame.id)),
    open = roots.filter((frame) => !blocked.has(frame.id)),
    hasNoCopy = roots.length + lines.length === 0,
    [one] = chosen.size === 1 ? chosen : [],
    from = frames.find((frame) => frame.id === one),
    line = edges.find((edge) => edge.id === one),
    linesHere = edges.filter((edge) => one !== undefined && linked(edge).includes(one)),
    seated = seatedIn(frames),
    loose = free.filter((frame) => !seated.has(frame.id)),
    units = unitsOf(loose),
    ids = loose.map((frame) => frame.id),
    grouped = free.filter((frame) => groupMates(frame, frames).length > 1),
    isLocked = open.length > 0 && open.every((frame) => frame.locked),
    isHidden = free.length > 0 && free.every((frame) => frame.hidden === true)
  const order = (id: Way, says: string, keys: string): Action => {
    const edits = () => ordering(free, frames, id)
    return {
      id,
      part: 'Arrange',
      says: nameIn(says),
      keys: [keys],
      // It looks at every frame, so only where it is shown or pressed, and not on every press on the board.
      get off() {
        return edits().length === 0
      },
      run: () => void send(edits(), says),
    }
  }
  const arrange = (
    id: ActionId,
    says: string,
    icon: NonNullable<Action['icon']>,
    axis: 'x' | 'y',
    mode: 'start' | 'center' | 'end' | 'distribute',
    key?: string,
  ): Action => ({
    id,
    part: 'Arrange',
    says: nameIn(says),
    icon,
    ...(key === undefined ? {} : { keys: [key] }),
    off: units.length < (mode === 'distribute' ? 3 : 2),
    run: () => void send([{ edit: 'arrangeFrames', ids, axis, mode }], says),
  })
  const flip = (id: 'flipX' | 'flipY', says: string, keys: string, axis: 'x' | 'y'): Action => ({
    id,
    part: 'Arrange',
    says: nameIn(says),
    icon: id,
    keys: [keys],
    off: loose.length + lines.length === 0,
    run: () => void send([{ edit: 'flipFrames', ids: [...ids, ...lines.map((edge) => edge.id)], axis }], says),
  })
  /** Taking the tool that is out already puts it away. */
  const take = (
    id: Exclude<Tool, Kind | 'ready'>,
    says: string,
    icon: NonNullable<Action['icon']>,
    key: string,
  ): Action => ({
    id,
    part: 'Tools',
    says: nameIn(says),
    icon,
    keys: [key],
    on: tool === id,
    run: () => doing.setTool(tool === id ? 'select' : id),
  })
  /** Something to put on the board: the next press there says where. */
  const make = (id: ActionId, kind: Kind, says: string, { key, icon }: Made): Action => ({
    id,
    part: 'Tools',
    says: nameIn(says),
    on: tool === kind,
    ...(key === undefined ? {} : { keys: [key] }),
    ...(icon === undefined ? {} : { icon }),
    run: () => doing.setTool(tool === kind ? 'select' : kind),
    atOnce: () => doing.add(kind),
  })
  /** What asks for more before it is on the board. */
  const insert = (id: ActionId, says: string, icon: NonNullable<Action['icon']>, run: () => void): Action => ({
    id,
    part: 'Tools',
    says: nameIn(says),
    icon,
    run,
  })
  const convertible = free.filter((frame) => {
    const saved = view.reader.frames.get(frame.id)
    return saved !== undefined && isConvertible(saved) && isTurnable(frames, frame)
  })
  const turnInto = (id: ActionId, to: Preset, says: string): Action => ({
    id,
    part: 'Edit',
    says: nameIn(says),
    off:
      convertible.length === 0 ||
      convertible.length < free.length ||
      convertible.every((frame) => frame.card === undefined && (frame.style?.preset ?? 'rect') === to),
    run: () => void send([{ edit: 'convertFrames', ids: convertible.map((frame) => frame.id), to }], says),
  })
  const letters = (id: ActionId, says: string, keys: string, way: 1 | -1): Action => {
    const edits = lettering(free, way)
    return { id, part: 'Edit', says, keys: [keys], off: edits.length === 0, run: () => void send(edits, says) }
  }
  const walking = sideNames.map((side): Action => {
    const next = () => (from !== undefined ? walked(from, side, frames, edges) : line && endOf(line, side, frames))
    return {
      id: `walk ${side}`,
      part: 'Connect',
      says: ways[side].walk,
      keys: [`Alt+${ways[side].key}`],
      get off() {
        return next() === undefined
      },
      run: () => {
        const to = next()
        if (to !== undefined) doing.goTo(to)
      },
    }
  })
  const growing = sideNames.map(
    (side): Action => ({
      id: `grow ${side}`,
      part: 'Connect',
      says: ways[side].grow,
      keys: [`Mod+${ways[side].key}`],
      off: from === undefined || !free.includes(from),
      run: () => {
        if (from !== undefined) doing.grow(from, side)
      },
    }),
  )
  const sizable = resizableOf(free, frames, chosen.size)
  const size = (side: Side, says: string, by: { readonly x: number; readonly y: number }): Action => ({
    id: `size ${side}`,
    part: 'Arrange',
    says: nameIn(says),
    keys: [`Shift+Alt+${ways[side].key}`],
    off: sizable.length === 0,
    run: () => void send(sizing(sizable, by, frames), says),
  })
  const cropping: readonly Action[] =
    from?.artwork?.kind === 'picture' && can('setPicture')
      ? [
          {
            id: 'crop',
            part: 'Edit',
            says: phrase('Crop the picture'),
            keys: ['Enter'],
            off: !free.includes(from),
            run: doing.crop,
          },
        ]
      : []
  const mayWriteLine =
    line !== undefined &&
    can('labelConnector') &&
    !frames.some((frame) => linked(line).includes(frame.id) && (frame.locked || blocked.has(frame.id)))
  const tools = [
    take('select', 'Select', 'pointer', 'V'),
    take('lasso', 'Select with a lasso', 'lasso', 'S'),
    take('hand', 'Move the board', 'hand', 'H'),
  ]
  const reading: readonly Action[] = [
    {
      id: 'copy',
      part: 'Edit',
      says: phrase('Copy'),
      keys: ['Mod+C'],
      isNative: true,
      off: hasNoCopy,
      run: () => clipboard('copy'),
    },
    {
      id: 'selectAll',
      part: 'Edit',
      says: phrase('Select all'),
      keys: ['Mod+A'],
      off: frames.length + edges.length === 0,
      run: () => doing.choose(everything(frames, edges)),
    },
    {
      id: 'invert',
      part: 'Edit',
      says: phrase('Select the others'),
      keys: ['Shift+I'],
      off: chosen.size === 0,
      run: () => doing.choose(others(chosen, frames, edges)),
    },
    {
      id: 'chooseMore',
      part: 'Edit',
      says: phrase('Choose more'),
      on: board.adds,
      off: chosen.size === 0,
      run: doing.chooseMore,
    },
    ...(doing.copyLink === undefined
      ? []
      : [
          {
            id: 'copyLink',
            part: 'Edit',
            says: phrase('Copy link to this'),
            icon: 'link',
            off: one === undefined,
            run: () => {
              if (one !== undefined) doing.copyLink?.(one)
            },
          } satisfies Action,
        ]),
    ...walking,
    {
      id: 'linesHere',
      part: 'Connect',
      says: phrase('Go to a line of this'),
      keys: ['G'],
      off: linesHere.length === 0,
      run: () => doing.goToLine(linesHere),
    },
    ...(atLeast(view.role, 'commenter') && view.closed === undefined
      ? [
          {
            id: 'comment',
            part: 'Edit',
            says: one === undefined ? phrase('Comment here') : phrase('Comment on it'),
            icon: 'quote',
            keys: ['C'],
            off: chosen.size > 1,
            run: doing.comment,
          } satisfies Action,
        ]
      : []),
  ]
  const looking: readonly Action[] = [
    { id: 'zoomIn', part: 'View', says: phrase('Zoom in'), keys: ['Mod+=', 'Mod++'], run: () => doing.scale(1.25) },
    { id: 'zoomOut', part: 'View', says: phrase('Zoom out'), keys: ['Mod+-'], run: () => doing.scale(0.8) },
    { id: 'zoomReset', part: 'View', says: phrase('Zoom to 100%'), keys: ['Mod+0'], run: doing.resetZoom },
    { id: 'fit', part: 'View', says: phrase('Show the whole board'), keys: ['Shift+1'], run: doing.fit },
    {
      id: 'fullScreen',
      part: 'View',
      says: phrase('Full screen'),
      icon: 'expand',
      keys: ['Shift+0'],
      off: doing.fullScreen === undefined,
      run: () => doing.fullScreen?.(),
    },
    {
      id: 'zoomToSelection',
      part: 'View',
      says: phrase('Zoom to selection'),
      keys: ['Shift+2'],
      off: chosen.size === 0,
      run: doing.zoomToChosen,
    },
    {
      id: 'find',
      part: 'View',
      says: can('replaceText') ? phrase('Find and replace') : phrase('Find'),
      icon: 'search',
      keys: [findKeys],
      run: doing.find,
    },
    { id: 'outline', part: 'View', says: phrase('Outline and slides'), keys: ['Shift+O'], run: doing.showOutline },
    {
      id: 'map',
      part: 'View',
      says: board.showsMap ? phrase('Hide the map') : phrase('Show the map'),
      keys: ['M'],
      run: doing.turnMap,
    },
    { id: 'present', part: 'View', says: phrase('Present'), icon: 'play', keys: ['Mod+Enter'], run: doing.present },
    {
      id: 'panel',
      part: 'View',
      says: board.panel ? phrase('Hide the panel') : phrase('Show the panel'),
      icon: 'settings',
      run: doing.togglePanel,
    },
    {
      id: 'palette',
      part: 'View',
      says: phrase('Find an action'),
      icon: 'search',
      keys: ['Mod+K'],
      run: doing.showPalette,
    },
    {
      id: 'shortcuts',
      part: 'View',
      says: phrase('Keyboard shortcuts'),
      icon: 'help',
      keys: ['?'],
      run: doing.showShortcuts,
    },
  ]
  if (!can('addFrame')) return [...tools, ...reading, ...looking]
  return [
    ...tools,
    make('note', 'note', 'Add a note', { key: 'N', icon: 'quote' }),
    make('text', 'text', 'Add text', { key: 'T', icon: 'textColour' }),
    make('box', 'box', 'Add a box', { key: 'R', icon: 'textBox' }),
    make('ellipse', 'ellipse', 'Add an ellipse', { key: 'O' }),
    make('diamond', 'diamond', 'Add a decision', { key: 'D' }),
    make('section', 'section', 'Add a section', { key: 'F' }),
    {
      id: 'templates',
      part: 'Tools',
      says: phrase('Templates'),
      icon: 'deck',
      keys: ['Shift+T'],
      run: doing.openTemplates,
    },
    take('line', 'Draw a line', 'line', 'L'),
    take('arrow', 'Draw an arrow', 'arrow', 'A'),
    take('draw', 'Draw with a pen', 'pen', 'P'),
    take('erase', 'Erase strokes', 'eraser', 'E'),
    {
      id: 'keepTool',
      part: 'Tools',
      says: phrase('Keep the tool after adding'),
      icon: 'lock',
      keys: ['Q'],
      on: board.keepsTool,
      run: () => doing.keepTool(!board.keepsTool),
    },
    {
      id: 'undo',
      part: 'Edit',
      says: phrase('Undo'),
      icon: 'undo',
      keys: ['Mod+Z'],
      off: !view.canUndo,
      run: () => doing.step('undo'),
    },
    {
      id: 'redo',
      part: 'Edit',
      says: phrase('Redo'),
      icon: 'redo',
      keys: ['Mod+Shift+Z', 'Mod+Y'],
      off: !view.canRedo,
      run: () => doing.step('redo'),
    },
    {
      id: 'cut',
      part: 'Edit',
      says: phrase('Cut'),
      keys: ['Mod+X'],
      isNative: true,
      off: free.length + lines.length === 0,
      run: () => clipboard('cut'),
    },
    ...reading,
    {
      id: 'paste',
      part: 'Edit',
      says: phrase('Paste'),
      keys: ['Mod+V'],
      isNative: true,
      run: () => clipboard('paste'),
    },
    {
      id: 'copyStyle',
      part: 'Edit',
      says: phrase('Copy style'),
      keys: ['Mod+Alt+C'],
      off: doing.copyStyle === undefined,
      run: () => doing.copyStyle?.(),
    },
    {
      id: 'pasteStyle',
      part: 'Edit',
      says: phrase('Paste style'),
      keys: ['Mod+Alt+V'],
      off: doing.pasteStyle === undefined,
      run: () => doing.pasteStyle?.(),
    },
    {
      id: 'duplicate',
      part: 'Edit',
      says: board.hasCells === true ? phrase('Duplicate the table') : phrase('Duplicate'),
      icon: 'duplicate',
      keys: ['Mod+D'],
      off: hasNoCopy,
      run: doing.duplicate,
    },
    {
      id: 'delete',
      part: 'Edit',
      says: board.hasCells === true ? phrase('Delete the table') : phrase('Delete'),
      icon: 'bin',
      keys: ['Delete', 'Backspace'],
      off: free.length === 0 && roots.length === chosen.size,
      run: doing.remove,
    },
    // Before writing, which has the same key and is off for a picture.
    ...cropping,
    {
      id: 'write',
      part: 'Edit',
      says: phrase('Write on it'),
      keys: ['Enter', 'F2'],
      off:
        !mayWriteLine &&
        (chosen.size !== 1 ||
          free.length !== 1 ||
          free[0]?.artwork !== undefined ||
          free[0]?.matrix?.plot !== undefined),
      run: doing.write,
    },
    ...(line === undefined
      ? []
      : [
          {
            id: 'addLabel',
            part: 'Edit',
            says: phrase('Add a label to the line'),
            keys: ['Shift+Enter'],
            off: !mayWriteLine,
            run: doing.addLabel,
          } satisfies Action,
          {
            id: 'turnLine',
            part: 'Edit',
            says: phrase('Turn the line round'),
            off: !mayWriteLine,
            run: doing.turnLine,
          } satisfies Action,
        ]),
    letters('larger', phrase('Larger text'), 'Mod+Shift+.', 1),
    letters('smaller', phrase('Smaller text'), 'Mod+Shift+,', -1),
    turnInto('toNote', 'note', 'Turn into a note'),
    turnInto('toBox', 'rect', 'Turn into a box'),
    turnInto('toText', 'text', 'Turn into text'),
    {
      id: 'toCard',
      part: 'Edit',
      says: phrase('Turn into a card'),
      off:
        convertible.length === 0 ||
        convertible.length < free.length ||
        convertible.some((frame) => frame.card !== undefined || frame.branches !== undefined || frame.entity),
      run: () =>
        void send(
          convertible.map(({ id }) => ({ edit: 'setCard', id })),
          'Turn into a card',
        ),
    },
    {
      id: 'group',
      part: 'Arrange',
      says: phrase('Group'),
      icon: 'group',
      keys: ['Mod+G'],
      off: free.length < 2 || (grouped.length === free.length && new Set(free.map((frame) => frame.group)).size === 1),
      run: () => void send(grouping(free), 'Group'),
    },
    {
      id: 'ungroup',
      part: 'Arrange',
      says: phrase('Ungroup'),
      keys: ['Mod+Shift+G'],
      off: grouped.length === 0,
      run: () => void send(ungrouping(free), 'Ungroup'),
    },
    {
      id: 'lock',
      part: 'Arrange',
      says: isLocked ? phrase('Unlock') : phrase('Lock'),
      icon: 'lock',
      keys: ['Mod+Shift+L'],
      off: open.length === 0,
      run: () => void send(locking(open, !isLocked), isLocked ? 'Unlock' : 'Lock'),
    },
    {
      id: 'hide',
      part: 'Arrange',
      says: isHidden ? phrase('Show in presentation') : phrase('Hide in presentation'),
      off: free.length === 0,
      run: () => void send(hiding(free, !isHidden), 'Change presentation visibility'),
    },
    ...sectionActions({
      ...{
        reader: view.reader,
        frames,
        free,
        holdsLocked: free.length < roots.length,
        seated,
        choose: doing.choose,
        can,
        send,
      },
    }),
    order('front', 'Bring to front', 'Mod+Shift+]'),
    order('forward', 'Bring forward', 'Mod+]'),
    order('backward', 'Send backward', 'Mod+['),
    order('back', 'Send to back', 'Mod+Shift+['),
    arrange('left', 'Align left', 'leftEdge', 'x', 'start', 'Mod+Shift+ArrowLeft'),
    arrange('centre', 'Align centres', 'centreLine', 'x', 'center'),
    arrange('right', 'Align right', 'rightEdge', 'x', 'end', 'Mod+Shift+ArrowRight'),
    arrange('top', 'Align top', 'topEdge', 'y', 'start', 'Mod+Shift+ArrowUp'),
    arrange('middle', 'Align middles', 'middleLine', 'y', 'center'),
    arrange('bottom', 'Align bottom', 'bottomEdge', 'y', 'end', 'Mod+Shift+ArrowDown'),
    arrange('across', 'Same space across', 'spreadAcross', 'x', 'distribute'),
    arrange('down', 'Same space down', 'spreadDown', 'y', 'distribute'),
    {
      id: 'tidy',
      part: 'Arrange',
      says: phrase('Tidy up'),
      icon: 'grid',
      off: units.length < 2,
      run: () => void send(tidying(loose), 'Tidy up'),
    },
    flip('flipX', 'Flip left to right', 'Shift+H', 'x'),
    flip('flipY', 'Flip upside down', 'Shift+V', 'y'),
    size('right', 'Make wider', { x: 20, y: 0 }),
    size('left', 'Make narrower', { x: -20, y: 0 }),
    size('bottom', 'Make higher', { x: 0, y: 20 }),
    size('top', 'Make lower', { x: 0, y: -20 }),
    ...growing,
    {
      id: 'connect',
      part: 'Connect',
      says: phrase('Connect it to another frame'),
      icon: 'arrow',
      keys: ['Shift+L'],
      off: from === undefined || !free.includes(from) || frames.length < 2,
      run: () => {
        if (from !== undefined) doing.connect(from)
      },
    },
    ...layoutActions(free, frames, board),
    {
      id: 'grid',
      part: 'View',
      says: phrase('Snap to the grid'),
      icon: 'grid',
      keys: ["Mod+'"],
      on: board.grid,
      run: () => doing.setGrid(!board.grid),
    },
    { id: 'themes', part: 'View', says: phrase('Theme of the board'), icon: 'fill', run: doing.showThemes },
    ...looking,
    make('table', 'table', 'Add a table', { icon: 'table' }),
    make('newChart', 'chart', 'Add a chart', { icon: 'chart' }),
    make('taskCard', 'taskCard', 'Add a card', { icon: 'check' }),
    make('kanban', 'kanban', 'Add a kanban', { icon: 'sheet' }),
    make('swimlanes', 'swimlanes', 'Add swimlanes', { icon: 'freeze' }),
    make('swimlanesDown', 'swimlanesDown', 'Add swimlanes that go down', { icon: 'sheet' }),
    make('schedule', 'schedule', 'Add a schedule', { icon: 'freeze' }),
    make('mindMap', 'mindMap', 'Add a mind map', { icon: 'group' }),
    insert('diagram', 'Add a diagram', 'shape', () => doing.openForm('diagram')),
    insert('formula', 'Add a formula', 'sum', () => doing.openForm('formula')),
    insert('noteList', 'Add notes from a list', 'bullets', () => doing.openForm('notes')),
    insert('webLink', 'Add a link', 'link', () => doing.openForm('link')),
    insert('picture', 'Add a picture', 'picture', doing.addPicture),
    ...(Object.keys(shapeKinds) as Preset[])
      .filter((preset) => !hasOwnKey.has(preset))
      .map((preset) =>
        make(`add ${preset}`, preset, phrase('Add shape: {shape}', { shape: nameIn(shapeKinds[preset].says) }), {
          icon: 'shape',
        }),
      ),
    ...(board.work ?? []),
  ]
}
