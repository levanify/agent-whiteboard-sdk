import {
  atLeast,
  type BoardReader,
  type Box,
  boards,
  type Connector,
  commentedOn,
  contentMarks,
  type Difference,
  drawnExtent,
  type FileHost,
  type FileView,
  type FontBook,
  framesOf,
  isRefusal,
  noteGrid,
  noteLetters,
  opened,
  placeIndex,
  type Refusal,
  type SpatialIndex,
  scene,
  type Viewport,
  viewport,
} from '@agent-whiteboard/engine'
import {
  type ClipboardEvent,
  type DragEvent,
  Fragment,
  type MouseEvent,
  type ReactNode,
  type Ref,
  useId,
  useImperativeHandle,
  useMemo,
  useState,
} from 'react'
import { askForFiles } from '../controls/choose-files.tsx'
import { herald } from '../controls/herald.ts'
import { watchSize } from '../controls/hooks/frames.ts'
import { keepsFocus } from '../controls/hooks/keep-focus.ts'
import { Lifetime } from '../controls/hooks/lifetime.ts'
import { isTouchFirst, pointIn, scrolledTo } from '../controls/hooks/place.ts'
import { useRead } from '../controls/hooks/use-file.ts'
import { usePart } from '../controls/hooks/use-part.ts'
import { Spoken } from '../controls/spoken.tsx'
import { perLanguage, phrase } from '../language/phrase.ts'
import { reasonOf } from '../language/refusals.ts'
import { language } from '../language/speaking.ts'
import type { OwnNote } from '../private-writing.ts'
import type { Together } from '../together.ts'
import type { ActionId } from './actions.ts'
import type { Ready } from './aiming.ts'
import { growing } from './along.ts'
import { pictureKinds } from './any-picture.ts'
import { boardActions } from './board-actions.ts'
import { type BoardChange, type BoardHandle, type OwnButton, onlyReading, pictureOf, watching } from './board-handle.ts'
import { BranchesOnBoard } from './branches-on-board.tsx'
import { DropLine, KanbanButtons } from './cards.tsx'
import { deleting, turnOf } from './changes.ts'
import { ChartTip, keptTip, type Tip, tipAt } from './chart-editor.tsx'
import {
  around,
  type Chosen,
  drawn,
  groupMates,
  isOn,
  isTurnable,
  nothing,
  type Picked,
  type Point,
  picked,
  present,
  pressed,
  reaches,
  resizableOf,
  toggled,
} from './chosen.ts'
import { ChosenBar } from './chosen-bar.tsx'
import { pastedFrom } from './clipboard.ts'
import { newIn } from './comment-news.ts'
import { boardPlace, placeAt, placeName } from './comment-place.ts'
import { CommentPins, type Pin } from './comments.tsx'
import { ConnectorLayer } from './connectors.tsx'
import { ContextMenu, type MenuPlace } from './context-menu.tsx'
import { DifferenceMarks } from './difference-marks.tsx'
import { EditFormula } from './formula.tsx'
import { FrameFace, isTooSmall, needsPixel } from './frame-face.tsx'
import { type Controls, middle, type WorldFrame } from './frame-properties.tsx'
import type { TemplateShelf } from './gallery.tsx'
import { useGestures } from './gestures.ts'
import { groundKind, groundStyle } from './ground.ts'
import { Guides } from './guides.tsx'
import { InkPad } from './ink-pad.tsx'
import { pressing } from './keyboard.ts'
import { isTyping } from './keys.ts'
import { Loop } from './lasso.tsx'
import { LinePad } from './line-tool.tsx'
import { type LineWords, newWords } from './line-words.ts'
import { mapMemory } from './minimap.tsx'
import { doneNews, follow } from './news.ts'
import { SplitOffer } from './notes-form.tsx'
import { OnBoard } from './on-board.tsx'
import { paperUnder } from './on-canvas.ts'
import { type Reacting, reacting } from './on-frame.tsx'
import { Others } from './others.tsx'
import { frameUnder, Outlines } from './outlines.tsx'
import { type Over, OverCanvas } from './over-canvas.tsx'
import { type Choice, Palette } from './palette.tsx'
import { goToPart, homeOf } from './parts.ts'
import { pasting } from './pasting.ts'
import { firstBrush } from './pens.ts'
import { CropBar, type CropControls, CropOnBoard } from './picture-crop.tsx'
import { type Cropping, cropped as croppedEdits, cropping, isSamePicture } from './picture-steps.ts'
import { PlaceBar, PlacePad } from './place-tool.tsx'
import { afterWriting, givesWords, type Placing, placing } from './placing.ts'
import { Presenter } from './presenter.tsx'
import { keptPrivate, PrivateNotes } from './private-notes.tsx'
import { Properties, type Tab } from './properties.tsx'
import { hasRoomForMap, roomNow, useRoom } from './room.ts'
import { RotateHandle } from './rotate-handle.tsx'
import { Dots, LabelField, Selection } from './selection.tsx'
import { Shortcuts } from './shortcuts.tsx'
import { lookAt, sightOf } from './sight.ts'
import { connecting, type Form, facing, isKind, type Kind, nameOf, roomFor, type Side } from './steps.ts'
import { copyStyle, pasteStyle, styleClipboard } from './style-clipboard.ts'
import { cellBox, chosenCells, firstCell, type Range } from './table-range.ts'
import { type Telling, telling } from './telling.ts'
import { Toolbar } from './toolbar.tsx'
import type { Tool } from './tools.ts'
import { TouchName, useTouchNames } from './touch-names.tsx'
import { type Made, workActions } from './work-actions.ts'
import { around as roomAround, spotOf, World } from './world.tsx'
import { WritingField } from './writing.tsx'
import { wordless } from './writing-look.ts'
import { lookToWrite, watchKeyboard } from './writing-room.ts'

type Host = FileHost<BoardReader>
interface Editor {
  readonly fonts: FontBook
  readonly host: Host
  /** The other people on the board. Without it the board is for one person. */
  readonly together?: Together
  /** The address that opens this board at one frame or connector. Without it people cannot copy one. */
  readonly linkTo?: ((id: string) => string) | undefined
  /** Where people keep frames to use again. Without it they get only the built-in templates. */
  readonly templates?: TemplateShelf
  /** What to point out on the board, such as the differences from another version of it. */
  readonly marks?: readonly Difference[]
  /** Told of the frames and connectors each time a person chooses others. */
  readonly onChosen?: ((ids: readonly string[]) => void) | undefined
  /** Gets the files that a person drops or pastes and that are not pictures, and the point on the board. */
  readonly onFiles?: ((files: readonly File[], at: { readonly x: number; readonly y: number }) => void) | undefined
  /** Told of every change to what is on the board, whoever made it. */
  readonly onChange?: ((change: BoardChange) => void) | undefined
  /** Lets this person only look, whatever their role is. */
  readonly isReadOnly?: boolean | undefined
  /** Light or dark, whatever the page around it is. */
  readonly colours?: 'light' | 'dark' | undefined
  /** Actions to leave out: no button among the tools, no key and no line in a menu. The panel keeps its controls. */
  readonly without?: readonly ActionId[] | undefined
  /** Buttons of the page, among the tools. */
  readonly buttons?: readonly OwnButton[] | undefined
  /** Gets what the page can do with the editor, as a ref does. */
  readonly handle?: Ref<BoardHandle> | undefined
}
interface Canvas extends Editor {
  readonly view: FileView<BoardReader>
  readonly frames: ReturnType<typeof scene>
  /** Folded branches of mind maps that this person opened by finding something in them, such as `b_1/n_2`. */
  readonly open: ReadonlySet<string>
  readonly setOpen: (open: ReadonlySet<string>) => void
  readonly edges: readonly Connector[]
  readonly pins: readonly Pin[]
  readonly byId: ReadonlyMap<string, WorldFrame>
  readonly blocked: ReadonlySet<string>
  readonly index: SpatialIndex<Spot>
  readonly tell: Telling
}

/** Where each frame is painted, to know which of them are in sight. */
function Watch({ host, tell }: { readonly host: Host; readonly tell: (change: BoardChange) => void }): ReactNode {
  return <span ref={() => watching(host, tell)} hidden />
}
const turnFullScreen = (): void => {
  const board = document.activeElement?.closest('.ao-board') ?? document.querySelector('.ao-board')
  // The browser can say no, and then everything stays as it is.
  void (document.fullscreenElement === null ? board?.requestFullscreen() : document.exitFullscreen())?.catch(
    () => undefined,
  )
}
const paintBoxes = (frames: Canvas['frames']) =>
  frames.flatMap(({ id, paint }) => (paint === null ? [] : [{ id, ...spotOf(paint) }]))
type Spot = ReturnType<typeof paintBoxes>[number]
const zoomWithin = (zoom: number): number => Math.max(1 / 64, Math.min(64, zoom))

export function BoardEditor(asked: Editor): ReactNode {
  const props = asked.isReadOnly === true ? { ...asked, host: onlyReading(asked.host) } : asked
  // The reader is one object that changes in place, so all that is drawn is read here, each time it changes.
  const { view, saved, edges, pins } = useRead(props.host, (view) => ({
    view,
    saved: scene(view.reader),
    edges: Array.from(view.reader.edges.values()),
    pins: boards.discussions(view.reader),
  }))
  const [open, setOpen] = useState<ReadonlySet<string>>(nothing),
    frames = opened(saved, open)
  const byId = new Map<string, WorldFrame>(),
    blocked = new Set<string>()
  for (const frame of frames) {
    byId.set(frame.id, frame)
    if (frame.parent !== null && (byId.get(frame.parent)?.locked === true || blocked.has(frame.parent)))
      blocked.add(frame.id)
  }
  const index = placeIndex(paintBoxes(frames)),
    talks = isRefusal(pins) ? [] : pins
  const tell = telling(frames, edges, talks)
  return (
    <FrameCanvas
      key={view.goTo?.turn ?? 0}
      {...props}
      view={view}
      frames={frames}
      open={open}
      setOpen={setOpen}
      edges={edges}
      pins={talks}
      byId={byId}
      blocked={blocked}
      index={index}
      tell={tell}
    />
  )
}

/** The place of the label of a connector, or the middle of a frame. */
function middleOf(id: string | undefined, { frames, edges, byId }: Pick<Canvas, 'frames' | 'edges' | 'byId'>) {
  const path = drawn(
    edges.filter((edge) => edge.id === id),
    frames,
    edges,
  )[0]?.path
  if (path !== undefined) return { x: path.label.x, y: path.label.y }
  const frame = byId.get(id ?? '')
  return frame === undefined ? undefined : middle(frame)
}
/** All that these draw together: the lines take their way around the other frames. */
const extentAmong = (
  some: readonly WorldFrame[],
  edges: readonly Connector[],
  { frames, edges: among }: Pick<Canvas, 'frames' | 'edges'>,
) =>
  drawnExtent(
    some,
    drawn(edges, frames, among).map(({ path }) => path),
  )
/** Where to look from to see the whole board, or nothing if it is empty. */
function fitted(host: Host, size: { readonly width: number; readonly height: number }, most: number) {
  const { reader } = host.view(),
    frames = scene(reader),
    edges = [...reader.edges.values()]
  const whole = extentAmong(frames, edges, { frames, edges })
  return whole && sightOf(whole, size, most)
}
function home(): Viewport {
  const start = viewport({ center: { x: 0, y: 0 }, zoom: 1, width: 1, height: 1 })
  if (isRefusal(start)) throw new Error(start.message)
  return start
}
/** As many edits as the server takes in one change. */
const mostEdits = 1_000

interface Mouse {
  readonly clientX: number
  readonly clientY: number
}
/**
 * Where the mouse is over the canvas, for what is pasted. With a ref the React compiler would skip the whole canvas, and
 * every press would draw all frames again.
 */
function watchMouse() {
  let last: Mouse | undefined
  return {
    at: () => last,
    goes: (at: Mouse | undefined) => {
      last = at
    },
  }
}

// The React compiler keeps what a hook gives back. The same lines inside the canvas would be worked out again for every
// press, and then all frames would be drawn again too.
/** What is chosen, and what of it this person can change. */
function useChoice(first: string | undefined, { frames, edges, byId, blocked }: Canvas) {
  const [selected, setSelected] = useState<Chosen>(() => (first === undefined ? nothing : new Set([first])))
  const chosen = present(selected, byId, edges),
    chosenNow = picked(chosen, frames, edges)
  const free = (frame: WorldFrame | undefined) => frame !== undefined && !frame.locked && !blocked.has(frame.id),
    openEdges = edges.filter((edge) => chosen.has(edge.id) && framesOf(edge).every((id) => free(byId.get(id)))),
    isOpen = new Set(openEdges),
    openFrames = frames.filter((frame) => chosen.has(frame.id) && free(frame)),
    changeable: Picked = {
      ...chosenNow,
      roots: chosenNow.roots.filter(free),
      lines: chosenNow.lines.filter((edge) => isOpen.has(edge)),
    }
  const one = chosen.size === 1 ? [...chosen][0] : undefined,
    active = byId.get(one ?? '')
  return { chosen, chosenNow, openEdges, openFrames, changeable, one, active, setSelected }
}
/** Where the board is seen from, what is in sight from there, and what does not show at all. */
function useSight(first: string | undefined, canvas: Canvas, presenting: boolean) {
  const { frames, index } = canvas
  const [position, setPosition] = useState(() => ({ center: middleOf(first, canvas) ?? middle(frames[0]), zoom: 1 })),
    [size, setSize] = useState({ width: 1, height: 1 })
  const camera = viewport({ ...position, ...size })
  // The hooks of the canvas have to run even when there is nowhere to look from.
  const current = isRefusal(camera) ? home() : camera
  const omitted = new Set<string>()
  if (presenting)
    for (const frame of frames)
      if (frame.hidden || (frame.parent !== null && omitted.has(frame.parent))) omitted.add(frame.id)
  const { left, top, right, bottom } = roomAround(current.region)
  return {
    camera,
    current,
    omitted,
    inSight: () => index.visible(current),
    /** What is in sight or just outside. Both stay the same objects for most of the way while the board moves. */
    near: { left, top, right, bottom },
    nearby: index.within({ left, top, right, bottom }),
    size,
    setSize,
    setPosition,
  }
}

/** They stay the same while something is dragged, and with them the bar and the panel that show them. */
const useActions = (
  board: Parameters<typeof boardActions>[0],
  doing: Parameters<typeof boardActions>[1],
  without: readonly ActionId[] = none,
): ReturnType<typeof boardActions> =>
  useMemo(() => boardActions(board, doing).filter(({ id }) => !without.includes(id)), [board, doing, without])
const none: readonly ActionId[] = []
interface Drawn extends Pick<Canvas, 'frames' | 'byId' | 'fonts' | 'tell'> {
  readonly saved: readonly WorldFrame[]
  readonly visible: readonly Spot[]
  readonly copies: readonly WorldFrame[]
  readonly omitted: ReadonlySet<string>
  readonly writing: string | undefined
  readonly chosen: Chosen
  readonly faces: number
  readonly reacting: Reacting
  readonly lifted: ReadonlySet<string>
  readonly zoom: number
}
/** The frames in sight. They stand by themselves, so that a press on a tool or a tab passes thousands of them by. */
function Frames(props: Drawn): ReactNode {
  const { frames, saved, byId, fonts, visible, copies, omitted, writing, chosen, faces, reacting, lifted, zoom } = props
  const isOnPaper = paperUnder(frames, saved)
  const face = (item: WorldFrame, { x, y, width, height }: Box, isCopy: boolean) => (
    <FrameFace
      key={isCopy ? `copy/${item.id}` : item.id}
      item={item}
      {...props.tell.frame(item)}
      x={x}
      y={y}
      width={width}
      height={height}
      pixel={needsPixel(item) ? 1 / zoom : 1}
      selected={!isCopy && chosen.has(item.id)}
      isLifted={lifted.has(item.id)}
      isTiny={isTooSmall(item, zoom)}
      isOnPaper={isOnPaper(item)}
      fonts={fonts}
      faces={faces}
      reacting={reacting}
    />
  )
  return (
    <>
      {visible.map((at) => {
        const item = byId.get(at.id)
        if (item === undefined || omitted.has(at.id)) return null
        // The title of a section is written above it, so the section itself stays.
        if (at.id !== writing || item.style?.preset === 'section' || item.formula !== undefined)
          return face(item, at, false)
        const rest = wordless(item)
        return rest === undefined ? null : face(rest, at, false)
      })}
      {copies.map((item) => face(item, item, true))}
    </>
  )
}

const noButtons: readonly OwnButton[] = []
const addsA = (kind: Kind): string => `Add ${nameOf(kind).toLowerCase()}`
const palettes = perLanguage(
  () =>
    ({
      actions: {
        asks: phrase('Find an action'),
        list: phrase('Actions'),
        none: phrase('Nothing you can do now has this name.'),
      },
      frames: { asks: phrase('Connect it to'), list: phrase('Frames'), none: phrase('No other frame has this name.') },
      lines: { asks: phrase('Go to a line'), list: phrase('Lines'), none: phrase('No line here has this name.') },
    }) as const,
)
const aboutBoard = (frames: number, lines: number): string =>
  phrase(
    '{frames} and {lines}. Tab goes from one to the next, F6 to the tools and the panel, and Shift O to the outline',
    {
      frames: phrase('{count} frame|{count} frames', { count: frames }),
      lines: phrase('{count} line|{count} lines', { count: lines }),
    },
  )

function FrameCanvas(props: Canvas): ReactNode {
  const {
    host,
    fonts,
    together,
    linkTo,
    onChosen,
    onFiles,
    onChange,
    handle,
    view,
    frames,
    open,
    setOpen,
    edges,
    pins,
    byId,
    blocked,
    tell,
  } = props
  const buttons = props.buttons ?? noButtons
  const destination = view.goTo?.place.split('/')[0]
  const isLost = destination !== undefined && middleOf(destination, props) === undefined
  const faces = usePart({ follow: (_part, notify) => fonts.whenLate(notify) }, 'fonts', () => fonts.arrived),
    heldStyle = usePart(styleClipboard, 'style', styleClipboard.held)
  const { chosen, chosenNow, openEdges, openFrames, changeable, one, active, setSelected } = useChoice(
    destination,
    props,
  )
  const canvas = useId()
  const [voice] = useState(herald),
    { say, region: heard } = voice
  const [keepFocus] = useState(() => keepsFocus(homeOf))
  const [presenting, setPresenting] = useState(false)
  const { camera, current, omitted, inSight, near, nearby, size, setSize, setPosition } = useSight(
    destination,
    props,
    presenting,
  )
  const [tool, setTool] = useState<Tool>('select'),
    [keepsTool, keepTool] = useState(false),
    // Where fingers can touch the screen, a pen is for drawing. Elsewhere it is a kind of mouse.
    [pens, setPens] = useState(() => ({ ...firstBrush, atOnce: matchMedia('(any-pointer: coarse)').matches })),
    [contact, setContact] = useState<PointerEvent>(),
    [holdsSpace, holdSpace] = useState(false),
    [grid, setGrid] = useState(false)
  const room = useRoom(),
    [touches, setTouches] = useState(isTouchFirst),
    [adds, setAdds] = useState(false),
    touchNames = useTouchNames()
  const [over, setOver] = useState<Over>(),
    [showsMap, showMap] = useState(() => hasRoomForMap() && mapMemory.read())
  const shut = (keys: readonly string[]) => setOpen(new Set([...open].filter((key) => !keys.includes(key))))
  const [crop, setCrop] = useState<Cropping>(),
    [writing, setWriting] = useState<string>(),
    [writingLine, writeLine] = useState<LineWords>(),
    [lastWritten, setLastWritten] = useState<WorldFrame>(),
    /** A new text. The board gets it with its first words, and without any it was never there. */
    [draft, setDraft] = useState<Placing>(),
    /** The private note that is written, as it was before. */
    [secret, writeSecret] = useState<OwnNote>(),
    /** The note that the last paste made from a text. */
    [pasted, setPasted] = useState<string>()
  const [panel, setPanel] = useState(() => roomNow() === 'wide'),
    [tab, setTab] = useState<Tab>('properties'),
    // A place that somebody pointed at to comment on. Otherwise it is what is chosen, or the middle of the view.
    [remark, setRemark] = useState<Point & { readonly on: string | undefined; readonly at: string }>()
  const [wrong, setWrong] = useState(
      isLost ? { says: phrase('What this link leads to is no longer on the board'), turn: 0 } : undefined,
    ),
    [menu, setMenu] = useState<MenuPlace>(),
    [showsShortcuts, showShortcuts] = useState(false),
    [finding, findIn] = useState<'actions' | 'frames' | 'lines'>(),
    [form, setForm] = useState<Form>(),
    [ready, setReady] = useState<Ready>(),
    [tip, setTip] = useState<Tip>(),
    [branch, pickBranch] = useState<string>()
  /** The same words twice are two refusals, and a screen reader has to read both. */
  const setIssue = (says: string | undefined) =>
    setWrong((old) => (says === undefined ? undefined : { says, turn: (old?.turn ?? 0) + 1 }))
  const reacts = reacting(
    host,
    view.me?.id,
    view.closed === undefined && atLeast(view.role, 'commenter') && view.me !== undefined,
    setIssue,
  )
  /** The chosen cells of the one table that is chosen. */
  const [cells, setCells] = useState<{ readonly table: string; readonly range: Range }>()
  const [mouse] = useState(watchMouse)
  const [news] = useState(() => (place: HTMLElement | null) => {
    if (place === null) return undefined
    const nameOf = (id: string) => {
      const { reader } = host.view()
      return telling(scene(reader), []).called(id)
    }
    return follow({ host, together, nameOf, say })
  })
  const [measure] = useState(() => (box: HTMLDivElement | null) => {
    if (box === null) return undefined
    // A board opens with all of it in sight, unless a link names a place on it.
    let isOpening = destination === undefined || isLost
    const read = () => {
      const { width, height } = scrolledTo(box)
      if (width <= 0 || height <= 0) return
      setSize((old) => (old.width === width && old.height === height ? old : { width, height }))
      if (isOpening) setPosition((old) => fitted(host, { width, height }, 1) ?? old)
      isOpening = false
    }
    // React listens passively, and then the browser would zoom the page as well.
    const wheel = (event: WheelEvent) => {
      event.preventDefault()
      const { width, height } = scrolledTo(box),
        lines = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16 : 1
      setPosition((old) => {
        const now = viewport({ ...old, width, height })
        if (isRefusal(now)) return old
        const next =
          event.ctrlKey || event.metaKey
            ? now.zoomAt(
                { ...pointIn(box, event), space: 'pixel' },
                zoomWithin(old.zoom * Math.exp((-event.deltaY * lines) / 300)),
              )
            : now.pan({ space: 'pixel', x: -event.deltaX * lines, y: -event.deltaY * lines })
        return isRefusal(next) ? old : { center: next.camera.center, zoom: next.camera.zoom }
      })
    }
    read()
    // So that the first key already reaches the board.
    if (document.activeElement === document.body) box.focus({ preventScroll: true })
    box.addEventListener('wheel', wheel, { passive: false })
    const life = new Lifetime()
    life.until(watchSize(box, read))
    watchKeyboard(box, life, (down) =>
      setPosition((old) => ({ ...old, center: { x: old.center.x, y: old.center.y - down / old.zoom } })),
    )
    return () => {
      box.removeEventListener('wheel', wheel)
      life.close()
    }
  })
  const { zoom, center } = current.camera,
    { roots } = chosenNow
  const free = (frame: WorldFrame | undefined): frame is WorldFrame =>
    frame !== undefined && !frame.locked && !blocked.has(frame.id)
  const range = active !== undefined && cells?.table === active.id ? cells.range : undefined,
    table = active?.matrix?.plot === undefined ? active?.matrix : undefined,
    inCells = range && active && table && chosenCells(active.id, table, range)
  const can: Controls['can'] = () => !presenting && view.closed === undefined && atLeast(view.role, 'editor')
  const startSecret = (note: OwnNote | undefined) => {
    writeSecret(note)
    if (note === undefined || !touches) return
    if (room === 'phone') setPanel(false)
    const { side } = noteGrid
    setPosition(lookToWrite({ ...note, width: side, height: side }, noteLetters(note.words), size, zoom))
  }
  /** The private notes on the board while they are on. */
  const privateNotes = () => together?.view().meeting.round?.notes
  const send: Controls['send'] = (all, message, since) => {
    let edits = all
    if (together !== undefined && together.view().meeting.round !== null && all.every(({ edit }) => can(edit))) {
      const { notes, others } = keptPrivate(all),
        [note, another] = notes
      for (const one of notes) together.privately.write(one)
      if (note?.words === '' && another === undefined) startSecret(note)
      else together.privately.settle()
      if (notes.length > 0) say(phrase('A private note|{count} private notes', { count: notes.length }), 'done')
      if (notes.length > 0 && others.length === 0) return true
      edits = others
    }
    if (!edits.every(({ edit }) => can(edit))) return false
    if (edits.length > mostEdits) {
      setIssue(phrase('Change at most {mostEdits} things at a time', { mostEdits }))
      return false
    }
    const failure = host.edit(edits, message, since)
    setIssue(failure && reasonOf(failure.refusal))
    if (failure === undefined) say(doneNews(edits, message, tell.called), 'done')
    return failure === undefined
  }
  /** The host says itself why something could not be undone. */
  const step = (way: 'undo' | 'redo') => {
    const before = host.view().notices.at(-1)?.id
    void host[way]().then(() => {
      if (host.view().notices.at(-1)?.id === before)
        say(way === 'undo' ? phrase('Undone') : phrase('Done again'), 'done')
    })
  }
  const choose = (next: Chosen) => {
    setSelected(next)
    setRemark(undefined)
    setIssue(undefined)
    setCells((old) => (next.has(old?.table ?? '') ? old : undefined))
    if (next.size === 0) setAdds(false)
    if (next.symmetricDifference(chosen).size === 0) return
    if (next.size > 1) say(phrase('{size} chosen', { size: next.size }), 'chosen')
    onChosen?.([...next])
  }
  const select = (id: string | undefined, recenter = false) => {
    choose(id === undefined ? nothing : new Set([id]))
    const place = recenter ? middleOf(id, props) : undefined
    if (place !== undefined) setPosition({ center: place, zoom })
  }
  const remarkAt =
    remark !== undefined && remark.on === one
      ? remark.at
      : active !== undefined
        ? `${active.id}/1/0`
        : (one ?? boardPlace(center))
  const nameOfPlace = (at: string): string => placeName(at, tell, edges)
  /** Moves the board only if the middle of this is out of sight. */
  const reveal = (box: Box) => {
    const at = middle(box),
      { left, right, top, bottom } = current.region
    if (at.x < left || at.x > right || at.y < top || at.y > bottom) setPosition({ center: at, zoom })
  }
  const navigate = (next: Viewport | Refusal) => {
    if (isRefusal(next)) setIssue(reasonOf(next))
    else setPosition({ center: next.camera.center, zoom: next.camera.zoom })
  }
  const scale = (factor: number) =>
    navigate(current.zoomAt({ x: size.width / 2, y: size.height / 2, space: 'pixel' }, zoomWithin(zoom * factor)))
  const fit = () => setPosition((old) => fitted(host, size, 1.5) ?? old)
  const chosenBox = () =>
    extentAmong(
      frames.filter((frame) => chosen.has(frame.id)),
      edges.filter((edge) => chosen.has(edge.id)),
      { frames, edges },
    )
  const togglePanel = () => {
    setPanel(!panel)
    // The sheet of a phone takes the lower half of the board, and what it is about may have been there.
    const box = room === 'phone' && !panel ? chosenBox() : undefined
    if (box !== undefined) setPosition(lookAt(box, { width: size.width, height: size.height * 0.44 }, zoom))
  }
  const zoomToChosen = () => {
    const box = chosenBox()
    if (box !== undefined) setPosition(sightOf(box, size, 2))
  }
  /** Shows what was just added, whole. On a phone, where a whole board is tiny, also large enough to go on with. */
  const show = (box: Box) => setPosition((touches ? lookAt : sightOf)(box, size, zoom))
  const look = (box: Box) => setPosition(lookAt(box, size, zoom))
  /** Gives the focus to something in the editor, once it is there. */
  const focusOn = (which: string) =>
    requestAnimationFrame(() =>
      document
        .getElementById(canvas)
        ?.closest('.ao-board')
        ?.querySelector<HTMLElement>(which)
        ?.focus({ preventScroll: true }),
    )
  /** Puts the keys on what was just added. In the panel they stay, as one goes on there. */
  const focusAdded = (added: Chosen) => {
    const [id, another] = added
    if (document.activeElement?.closest('.ao-panel') != null) return
    focusOn(
      id === undefined || another !== undefined ? '.ao-board-canvas' : `[data-frame="${id}"], [data-line="${id}"]`,
    )
  }
  const focusCanvas = () => document.getElementById(canvas)?.focus({ preventScroll: true })
  const picture = byId.get(crop?.id ?? ''),
    // Somebody else can delete the picture, or put another one or another crop in its place.
    cropped =
      crop !== undefined &&
      chosen.size === 1 &&
      chosen.has(crop.id) &&
      free(picture) &&
      isSamePicture(picture.artwork, crop.picture)
        ? { frame: picture, now: crop }
        : undefined
  const startCrop = (id: string) => {
    const frame = byId.get(id)
    if (frame === undefined || frame.artwork?.kind !== 'picture' || !free(frame) || !can('setPicture')) return
    select(id)
    setCrop(cropping(id, frame.artwork))
  }
  const endCrop = () => {
    setCrop(undefined)
    focusCanvas()
  }
  const keepCrop = () => {
    if (cropped === undefined) return
    const edits = croppedEdits(cropped.frame, cropped.now)
    endCrop()
    if (edits.length > 0) send(edits, 'Crop picture')
  }
  const crops: CropControls | undefined = cropped && { now: cropped.now, set: setCrop, keep: keepCrop, cancel: endCrop }
  const startWriting = (id: string, made?: WorldFrame) => {
    setWriting(id)
    const frame = touches ? (made ?? scene(host.view().reader).find((one) => one.id === id)) : undefined
    if (frame === undefined) return
    if (room === 'phone') setPanel(false)
    // The title of a section is written at its top.
    const box = frame.style?.preset === 'section' ? { ...frame, height: 0 } : frame
    setPosition(lookToWrite(box, frame.style?.size ?? 14, size, zoom))
  }
  const pickCells = (frame: WorldFrame, next: Range | undefined) => {
    setCells(next && { table: frame.id, range: next })
    if (!touches || next === undefined || range !== undefined || frame.matrix === undefined) return
    const box = cellBox(frame.matrix, next.at)
    if (zoom < 16 / 12) setPosition(lookToWrite({ ...box, x: frame.x + box.x, y: frame.y + box.y }, 12, size, zoom))
  }
  /** Puts something new in a box on the board, and goes on with it. */
  const place = (kind: Kind, box: Box): boolean => {
    const { theme } = host.view().reader,
      next = placing(kind, box, { frames, blocked, theme }),
      { id, edits } = next
    if (kind === 'text') {
      choose(nothing)
      setDraft(next)
      startWriting(id, next.frame)
      return true
    }
    if (!send(edits, addsA(kind))) return false
    select(id)
    setTab('properties')
    if (['table', 'schedule', 'mindMap', 'chart', 'kanban', 'swimlanes', 'swimlanesDown'].includes(kind))
      focusAdded(new Set([id]))
    else startWriting(id)
    return true
  }
  /** Lets people point to where it goes. */
  const aim = (next: Ready) => {
    setReady(next)
    setTool('ready')
    // Enter puts it in the middle, as it does with every other tool.
    focusOn('.ao-board-canvas')
  }
  const readyInMiddle = () => {
    if (ready?.middle() === true) setTool('select')
  }
  const placeWithTool = (kind: Kind, box: Box) => {
    if (place(kind, box) && !keepsTool) setTool('select')
  }
  /** In the middle, or beside what is there already. */
  const add = (kind: Kind) => {
    const { side } = noteGrid,
      hidden = privateNotes() ?? [],
      taken = [...frames, ...hidden.map(({ x, y }) => ({ x, y, width: side, height: side }))]
    const box = roomFor(kind, center, taken)
    // Writing looks for its own place on a phone, and has to come last.
    show(box)
    placeWithTool(kind, box)
  }
  const made: Made = (id, box) => {
    select(id)
    setTab('properties')
    show(box)
    focusAdded(new Set([id]))
  }
  const write = (id: string) => {
    select(id)
    startWriting(id)
  }
  const zoomTo = (to: number) => setPosition({ center, zoom: zoomWithin(to) })
  const goTo = (thing: WorldFrame | Connector) => {
    const isLine = 'from' in thing,
      place = isLine ? middleOf(thing.id, props) : undefined
    choose(new Set([thing.id]))
    if (!isLine) reveal(thing)
    else if (place !== undefined) reveal({ ...place, width: 0, height: 0 })
    focusOn(`[data-${isLine ? 'line' : 'frame'}="${thing.id}"]`)
  }
  const grow = (from: WorldFrame, side: Side) => {
    const { id, edits } = growing(from, side, frames)
    if (!send(edits, 'Add a connected frame', view.revision)) return
    const made = scene(host.view().reader).find((frame) => frame.id === id)
    if (made !== undefined) goTo(made)
  }
  const resizable: Picked = { ...changeable, roots: resizableOf(changeable.roots, frames, chosen.size) }
  const remove = () => {
    const edits = deleting(host.view().reader, changeable.roots, openEdges, chosen)
    const says =
      roots.length === 0 ? 'Delete connector' : chosen.size === 1 ? 'Delete frame' : `Delete ${chosen.size} things`
    if (edits.length === 0 || !send(edits, says)) return
    choose(nothing)
  }
  const worldAt = (event: { readonly clientX: number; readonly clientY: number }, box: Element | null): Point => {
    const world = box === null ? undefined : current.unproject({ ...pointIn(box, event), space: 'pixel' })
    return world === undefined || isRefusal(world) ? center : { x: world.x, y: world.y }
  }
  const frameAt = ({ x, y }: Point) => frames.findLast((frame) => isOn(frame, { x, y }) && !omitted.has(frame.id))

  const chooseAdded = (added: Chosen) => {
    choose(added)
    focusAdded(added)
  }
  const clipboard = () => pasting({ host, send, choose: chooseAdded, issue: setIssue, look, wrote: setPasted, onFiles })
  /** What something that moves or is new can line up with. */
  const framesInSight = () => inSight().flatMap(({ id }) => (omitted.has(id) ? [] : (byId.get(id) ?? [])))
  const gestures = useGestures({
    reader: () => host.view().reader,
    revision: view.revision,
    frames,
    byId,
    edges,
    blocked,
    inSight: framesInSight,
    chosen,
    viewport: current,
    pans: tool === 'hand' || holdsSpace,
    lassos: tool === 'lasso',
    presenting,
    adds,
    draw:
      tool === 'select' && pens.atOnce && can('drawStroke')
        ? (event) => {
            setContact(event)
            setTool('draw')
          }
        : undefined,
    grid,
    can,
    send,
    choose,
    navigate,
    duplicate: (what, by, joins) => clipboard().duplicate(what, by, joins),
  })
  const board = clipboard()
  const pasteAt = (): Point => {
    const at = mouse.at()
    return at === undefined ? center : worldAt(at, document.getElementById(canvas))
  }
  /** Whoever takes the arrow by hand wants to choose with the pen as well. */
  const takeTool = (next: Tool) => {
    setTool(next)
    if (isKind(next) || next === 'line' || next === 'arrow') {
      setForm(undefined)
      // So that Enter, Escape and the letters go to the board, and not to the button that was pressed.
      focusOn('.ao-board-canvas')
    }
    if (isKind(next)) return
    setPens({ ...pens, atOnce: next === 'draw' || next === 'erase' })
  }
  const actions = useActions(
    {
      view,
      can,
      send,
      frames,
      edges,
      blocked,
      chosen,
      picked: chosenNow,
      tool,
      keepsTool,
      grid,
      showsMap,
      adds,
      panel,
      work: free(active) ? workActions({ frame: active, frames, range, made, write, can, send }) : [],
      hasCells: inCells !== undefined,
    },
    {
      choose,
      setTool: takeTool,
      chooseMore: () => setAdds(!adds),
      keepTool: (keeps) => {
        keepTool(keeps)
        say(
          keeps ? phrase('Tools stay until you put them away') : phrase('Tools go away after they were used once'),
          'tool',
        )
      },
      add,
      clipboard: (what) => {
        if (inCells !== undefined && free(active))
          void board.cellsFromMenu(what, inCells, (next) => setCells({ table: active.id, range: next }))
        else if (what === 'paste')
          void board.pasteFromMenu(
            menu === undefined
              ? pasteAt()
              : worldAt({ clientX: menu.x, clientY: menu.y }, document.getElementById(canvas)),
          )
        else
          void board.copyFromMenu(what === 'cut' ? changeable : chosenNow).then((isCopied) => {
            if (isCopied && what === 'cut') remove()
          })
      },
      copyStyle: chosen.size === 1 && active !== undefined ? () => styleClipboard.keep(copyStyle(active)) : undefined,
      pasteStyle:
        heldStyle === undefined || openFrames.length === 0
          ? undefined
          : () =>
              send(
                pasteStyle(
                  heldStyle,
                  openFrames.map((frame) => frame.id),
                ),
                'Paste style',
              ),
      duplicate: () => board.duplicate(chosenNow, { x: 20, y: 20 }),
      remove,
      write: () => {
        if (active === undefined && one !== undefined) writeLine({ edge: one, which: undefined })
        if (!free(active)) return
        const first = table && firstCell(table)
        if (table === undefined) startWriting(active.id)
        else if (first !== undefined) setCells({ table: active.id, range: first })
      },
      crop: () => {
        if (cropped !== undefined) keepCrop()
        else if (active !== undefined) startCrop(active.id)
      },
      addLabel: () => {
        const line = edges.find(({ id }) => id === one)
        if (line !== undefined) writeLine(newWords(line))
      },
      turnLine: () => {
        if (one !== undefined) send([{ edit: 'turnConnectors', ids: [one] }], 'Turn a line round')
      },
      connect: () => findIn('frames'),
      goToLine: (lines) => {
        const [first, ...others] = lines
        if (others.length > 0) findIn('lines')
        else if (first !== undefined) goTo(first)
      },
      comment: () => {
        if (menu === undefined) setRemark(undefined)
        else if (active === undefined) {
          const at = worldAt({ clientX: menu.x, clientY: menu.y }, document.getElementById(canvas))
          setRemark({ ...at, on: one, at: placeAt(at, one, edges, frames) })
        }
        setTab('comments')
        setPanel(true)
        focusOn('.ao-panel .ao-writing textarea')
      },
      step,
      scale,
      resetZoom: () => setPosition({ center, zoom: 1 }),
      fit,
      zoomToChosen,
      fullScreen: document.fullscreenEnabled ? turnFullScreen : undefined,
      setGrid,
      showShortcuts: () => showShortcuts(true),
      showPalette: () => findIn('actions'),
      togglePanel,
      openForm: setForm,
      addPicture: () =>
        askForFiles({
          accept: pictureKinds,
          many: true,
          onFiles: (files) => void board.addFiles(files, center, frames, aim),
        }),
      grow,
      goTo,
      copyLink:
        linkTo === undefined
          ? undefined
          : (id) =>
              void navigator.clipboard
                .writeText(linkTo(id))
                .catch(() => setIssue(phrase('The browser did not let this page use the clipboard'))),
      find: () => {
        setTool('select')
        setOver('find')
        document.getElementById('ao-find')?.focus()
      },
      openTemplates: () => setOver('templates'),
      showThemes: () => {
        choose(nothing)
        setTab('properties')
        setPanel(true)
        focusOn('.ao-themes button')
      },
      showOutline: () => {
        const isShown = panel && (tab === 'outline' || tab === 'slides')
        setPanel(!isShown)
        if (isShown) return
        setTab('outline')
        focusOn('.ao-tree')
      },
      turnMap: () => {
        mapMemory.keep(!showsMap)
        showMap(!showsMap)
      },
      present: () => {
        choose(nothing)
        setTool('select')
        setOver(undefined)
        together?.stopFollowing()
        setPresenting(true)
      },
    },
    props.without,
  )
  useImperativeHandle(handle, () => ({
    goTo: (id) => {
      const thing = byId.get(id) ?? edges.find((edge) => edge.id === id)
      if (thing !== undefined) goTo(thing)
      return thing !== undefined
    },
    choose: (ids) => choose(present(new Set(ids), byId, edges)),
    chosen: () => [...chosen],
    zoom: (to) => {
      if (to === 'all') fit()
      else if (to === 'chosen') zoomToChosen()
      else zoomTo(to)
    },
    pick: takeTool,
    picture: (ids) => pictureOf(host.view().reader, fonts, ids),
  }))
  if (isRefusal(camera)) return <p role="alert">{camera.message}</p>

  const press = pressing({
    canvas,
    actions,
    frames,
    edges,
    one,
    changeable,
    isBusy: gestures.isBusy,
    presenting,
    can,
    send,
    holdSpace: () => holdSpace(true),
    placeInMiddle: isKind(tool) ? () => add(tool) : tool === 'ready' ? readyInMiddle : undefined,
    goTo,
    goToPart: (isBack) => goToPart(document.getElementById(canvas), isBack),
    escape: (isOnCanvas) => {
      if (gestures.isBusy) gestures.cancel()
      else if (cropped !== undefined) endCrop()
      else if (presenting) setPresenting(false)
      else if (over === 'find') setOver(undefined)
      else if (tool !== 'select') setTool('select')
      else {
        choose(nothing)
        if (isOnCanvas) focusCanvas()
      }
    },
  })
  const copyTo = (event: ClipboardEvent<HTMLElement>, isCut: boolean) => {
    if (presenting || isTyping(event.target) || document.getSelection()?.isCollapsed === false) return
    const copied = isCut && !can('deleteFrame') ? undefined : board.copy(isCut ? changeable : chosenNow)
    if (copied === undefined) return
    event.preventDefault()
    event.clipboardData.setData('text/html', copied.html)
    event.clipboardData.setData('text/plain', copied.text)
    if (isCut) remove()
  }
  const doubleClick = (event: MouseEvent<HTMLElement>) => {
    const id = gestures.lastPressed(),
      frame = byId.get(id ?? '')
    if (presenting || tool === 'hand') return
    if (frame === undefined) {
      if (id === undefined && can('addFrame')) place('note', roomFor('note', worldAt(event, event.currentTarget), []))
      return
    }
    // The first double-click on a group goes inside it, the next one writes.
    if (chosen.size > 1 && groupMates(frame, frames).length > 1) select(frame.id)
    else if (free(frame) && can('renameFrame') && frame.artwork === undefined && frame.matrix === undefined)
      startWriting(frame.id)
    else startCrop(frame.id)
  }
  const openMenu = (event: MouseEvent<HTMLElement>) => {
    if (presenting || isTyping(event.target)) return
    event.preventDefault()
    const { target, nativeEvent } = event,
      line = edges.find((edge) => edge.id === gestures.lastPressed()),
      item = byId.get(frameUnder(target) ?? '')
    if (item !== undefined) {
      if (!chosen.has(item.id)) choose(new Set(pressed(item, chosen, frames)))
      // The menu key opens it for what is chosen, wherever that is.
    } else if (target === event.currentTarget && 'pointerType' in nativeEvent && nativeEvent.pointerType !== '')
      choose(nothing)
    else if (line !== undefined && !chosen.has(line.id) && target instanceof Element && target.closest('.ao-lines'))
      choose(new Set([line.id]))
    setMenu({ x: event.clientX, y: event.clientY, isHeld: !event.isTrusted })
  }
  /** Files, and words or a link that are dragged here from another page. Words that are dropped on a field go into it. */
  const takes = ({ dataTransfer: { types }, target }: DragEvent<HTMLElement>): boolean =>
    types.includes('Files')
      ? can('insertPicture')
      : types.includes('text/plain') && !isTyping(target) && can('insertFrames')
  const drop = (event: DragEvent<HTMLElement>) => {
    if (!takes(event)) return
    event.preventDefault()
    const at = worldAt(event, event.currentTarget.querySelector('.ao-board-canvas')),
      dropped = pastedFrom(event.dataTransfer)
    void (dropped.files.length > 0 ? board.addFiles(dropped.files, at) : board.paste(dropped, at))
  }

  const shown = gestures.shown
  const displayed = shown === undefined ? byId : new Map<string, WorldFrame>(shown.map((frame) => [frame.id, frame]))
  const visible =
    shown === undefined
      ? nearby
      : paintBoxes(shown).filter(
          ({ x, y, width, height }) =>
            x <= near.right && x + width >= near.left && y <= near.bottom && y + height >= near.top,
        )
  // What is chosen is always there, so that the focus on it is not lost when the board moves on.
  const kept =
    active === undefined || presenting || visible.some(({ id }) => id === active.id)
      ? visible
      : [...visible, ...paintBoxes(shown ?? frames).filter(({ id }) => id === active.id)]
  const there = writing === secret?.id ? undefined : writing === draft?.id ? draft?.frame : byId.get(writing ?? '')
  if (there !== undefined && there !== lastWritten) setLastWritten(there)
  // Somebody else can delete it. The words of whoever is writing on it stay, and they decide.
  const written = there ?? (writing !== undefined && lastWritten?.id === writing ? lastWritten : undefined),
    onWritten = { isGone: there === undefined, mayWrite: can('renameFrame'), issue: setIssue }
  const choices: readonly Choice[] =
    finding === 'frames' && active !== undefined
      ? frames
          .filter((frame) => frame.id !== active.id && free(frame))
          .map((frame) => ({
            id: frame.id,
            says: tell.frame(frame).name,
            run: () => {
              const { edits } = connecting(active, facing(active, middle(frame)), frame, middle(frame))
              send(edits, `Connect it to ${tell.called(frame.id)}`)
            },
          }))
      : finding === 'lines'
        ? edges
            .filter((edge) => framesOf(edge).some((id) => id === one))
            .map((edge) => ({ id: edge.id, says: tell.line(edge), run: () => goTo(edge) }))
        : [
            ...buttons.filter(({ off }) => off !== true),
            ...actions.map((action) => ({ ...action, run: action.atOnce ?? action.run })),
          ]
  const putting = isKind(tool) ? tool : tool === 'ready' ? ready : undefined
  const { background } = view.reader
  const brush = tool === 'draw' || tool === 'erase' ? { ...pens, erases: tool === 'erase' } : undefined
  const ink = (next: typeof brush) => {
    if (next === undefined) return takeTool('select')
    setTool(next.erases ? 'erase' : 'draw')
    setPens({ ...next, atOnce: true })
  }
  /** What stands over the board to change one thing in it. Not while something moves or is written. */
  const isStill =
    shown === undefined &&
    gestures.copies.length === 0 &&
    written === undefined &&
    crops === undefined &&
    tool === 'select'
  const isPointing = tool === 'select' || tool === 'lasso' || tool === 'hand',
    goesAlong = new Set<string>(changeable.lines.map((edge) => edge.id))
  // One line alone has handles of its own.
  const box =
    !isPointing ||
    written !== undefined ||
    crops !== undefined ||
    !can('resizeFrame') ||
    (roots.length === 0 && chosen.size === 1)
      ? undefined
      : around([
          ...changeable.roots.map((frame) => displayed.get(frame.id) ?? frame),
          ...reaches(
            gestures.edges.filter((edge) => goesAlong.has(edge.id)),
            shown ?? frames,
            gestures.edges,
          ),
        ])
  return (
    <div
      ref={keepFocus}
      lang={language()}
      className="ao ao-board"
      style={props.colours && { colorScheme: props.colours }}
      // A press on something that takes no focus leaves the keys with the board.
      tabIndex={-1}
      data-room={room}
      data-touch={touches ? 'yes' : undefined}
      {...touchNames.listeners}
      onPointerDownCapture={(event) => {
        // A pen is as exact as a mouse, and the hand that holds it may use fingers too.
        if (event.pointerType !== 'pen') setTouches(event.pointerType === 'touch')
        touchNames.listeners.onPointerDownCapture(event)
      }}
      data-bar={brush !== undefined || form === 'link' || form === 'notes' || undefined}
      data-finds={over === 'find' || undefined}
      data-map={(showsMap && !presenting) || undefined}
      onKeyDown={press}
      onKeyUp={(event) => {
        if (event.key !== ' ' || !holdsSpace) return
        holdSpace(false)
        event.preventDefault()
      }}
      onBlur={() => holdSpace(false)}
      onCopy={(event) => copyTo(event, false)}
      onCut={(event) => copyTo(event, true)}
      onPaste={(event) => {
        if (isTyping(event.target) || !can('insertFrames')) return
        event.preventDefault()
        void board.paste(pastedFrom(event.clipboardData), pasteAt())
      }}
    >
      <Toolbar
        can={can}
        send={send}
        center={center}
        revision={view.revision}
        zoom={zoom}
        frames={frames}
        look={look}
        brush={brush}
        ink={ink}
        presenting={presenting}
        room={room}
        panel={panel}
        tool={tool}
        arm={(kind) => takeTool(tool === kind ? 'select' : kind)}
        insert={board.insert}
        addFiles={(files) => board.addFiles(files, center, frames, aim)}
        aim={aim}
        scale={scale}
        resetZoom={() => setPosition({ center, zoom: 1 })}
        fit={fit}
        togglePanel={togglePanel}
        actions={actions}
        buttons={buttons}
        form={form}
        setForm={setForm}
      />
      {wrong === undefined ? null : (
        <p key={wrong.turn} className="ao-wrong" role="alert">
          {wrong.says}
        </p>
      )}
      <Spoken region={heard}>
        <span ref={news} hidden />
        {onChange === undefined ? null : <Watch host={host} tell={onChange} />}
      </Spoken>
      {/* Here and not on the canvas, because the templates that an empty board offers lie over it. */}
      <div
        className="ao-board-middle"
        onDragOver={(event) => {
          if (takes(event)) event.preventDefault()
        }}
        onDrop={drop}
      >
        <div
          ref={measure}
          id={canvas}
          // A screen reader passes the keys on here. To read the board as a list there is the outline.
          role="application"
          aria-label={phrase('Board canvas')}
          aria-description={presenting ? undefined : aboutBoard(frames.length, edges.length)}
          className="ao-board-canvas"
          tabIndex={0}
          data-pans={presenting || tool === 'hand' || holdsSpace || gestures.isPanning ? 'yes' : 'no'}
          data-ground={groundKind(background)}
          style={groundStyle(background, current, grid)}
          {...gestures.canvas}
          onPointerDownCapture={(event) => {
            setTip(undefined)
            // A field in the panel keeps its words when it is left, and what is pressed here can take the field away.
            const field = document.activeElement
            if (field instanceof HTMLElement && isTyping(field) && !event.currentTarget.contains(field)) field.blur()
            // A press beside the picture keeps the crop, as it does with writing.
            if (event.target instanceof Element && event.target.closest('.ao-cropping') === null) keepCrop()
            gestures.canvas.onPointerDownCapture(event)
          }}
          onPointerMove={(event) => {
            mouse.goes({ clientX: event.clientX, clientY: event.clientY })
            gestures.canvas.onPointerMove(event)
            const at = worldAt(event, event.currentTarget)
            const next = gestures.isBusy ? undefined : tipAt(frameAt(at), at)
            setTip((old) => keptTip(old, next))
          }}
          onPointerDown={(event) => {
            const item = byId.get(frameUnder(event.target) ?? '')
            if (item === undefined) gestures.canvas.onPointerDown(event)
            else gestures.pressFrame(event, item)
          }}
          onClickCapture={(event) => {
            // A press with the mouse chooses it already. This one is from a screen reader.
            const id = event.detail === 0 ? frameUnder(event.target) : undefined
            if (id !== undefined) select(id)
          }}
          onPointerUp={(event) => {
            gestures.canvas.onPointerUp(event)
            // A finger cannot stand on a bar of a chart, so a tap tells its number.
            if (event.pointerType !== 'touch') return
            const at = worldAt(event, event.currentTarget)
            setTip(tipAt(frameAt(at), at))
          }}
          onPointerLeave={(event) => {
            mouse.goes(undefined)
            if (event.pointerType === 'mouse') setTip(undefined)
          }}
          onMouseDown={(event) => {
            if (isTyping(event.target)) return
            // The canvas has the focus and not the frame, which can go out of sight and take it along.
            event.preventDefault()
            focusCanvas()
          }}
          onFocus={(event) => {
            const id = event.target.dataset['frame']
            if (id !== undefined && !presenting && !chosen.has(id) && event.target.matches(':focus-visible')) select(id)
          }}
          onDoubleClick={doubleClick}
          onContextMenu={openMenu}
        >
          {frames.length === 0 && edges.length === 0 ? (
            <p className="ao-board-empty">
              {can('addFrame')
                ? touches
                  ? phrase('Tap twice anywhere to start your board.')
                  : phrase('Double-click anywhere to start your board.')
                : phrase('This board is empty.')}
            </p>
          ) : null}
          <World viewport={current}>
            <Frames
              frames={shown ?? frames}
              saved={frames}
              byId={displayed}
              visible={kept}
              tell={tell}
              copies={gestures.copies}
              omitted={cropped === undefined ? omitted : new Set([...omitted, cropped.frame.id])}
              writing={writing}
              chosen={chosen}
              fonts={fonts}
              faces={faces}
              reacting={reacts}
              lifted={gestures.lifted}
              zoom={zoom}
            />
          </World>
          <Outlines byId={displayed} chosen={chosen} viewport={current} />
          <BranchesOnBoard
            frames={shown ?? frames}
            omitted={omitted}
            blocked={blocked}
            chosen={chosen}
            viewport={current}
            isOpen={isStill && !presenting}
            select={select}
            reveal={reveal}
            pick={pickBranch}
            open={open}
            shut={shut}
            issue={setIssue}
            can={can}
            send={send}
          />
          <ConnectorLayer
            frames={shown ?? frames}
            saved={frames}
            edges={gestures.edges}
            blocked={blocked}
            omitted={omitted}
            viewport={current}
            revision={view.revision}
            chosen={chosen}
            begin={presenting ? undefined : gestures.pressConnector}
            nameOf={tell.line}
            select={select}
            writing={writingLine}
            write={writeLine}
            touches={touches}
            near={near}
            can={can}
            send={send}
          />
          {props.marks === undefined ? null : <DifferenceMarks marks={props.marks} viewport={current} />}
          {presenting ? null : (
            <CommentPins
              pins={pins}
              nameOf={({ comment }) => nameOfPlace(comment.at)}
              draft={panel && tab === 'comments' ? remark : undefined}
              isNew={({ comment }) => newIn([comment], { me: view.me?.id, seen: view.seen }).length > 0}
              viewport={current}
              open={({ comment }) => {
                select(commentedOn(comment))
                setTab('comments')
                setPanel(true)
              }}
            />
          )}
          {box === undefined ? null : (
            <Selection
              box={box}
              degrees={turnOf(changeable)}
              showsSize={gestures.isResizing}
              viewport={current}
              pressCorner={
                resizable.roots.length + resizable.lines.length === 0 ||
                // On something this small, the corners would leave a finger no place to hold it.
                (touches && Math.min(box.width, box.height) * zoom < 40 && resizable.roots.length > 0)
                  ? undefined
                  : (event, corner) => gestures.pressCorner(event, corner, resizable)
              }
            >
              {free(active) && !gestures.isBusy ? (
                <Fragment key={active.id}>
                  <RotateHandle
                    frame={active}
                    zoom={zoom}
                    turns={isTurnable(frames, active)}
                    touches={touches}
                    revision={view.revision}
                    can={can}
                    send={send}
                  />
                  {/* Among cells they would lie over the letters and numbers beside the table. */}
                  {inCells === undefined ? (
                    <Dots
                      frame={active}
                      viewport={current}
                      touches={touches}
                      revision={view.revision}
                      frameAt={frameAt}
                      select={select}
                      grow={(side) => grow(active, side)}
                      can={can}
                      send={send}
                    />
                  ) : null}
                </Fragment>
              ) : null}
            </Selection>
          )}
          {isStill && free(active) ? (
            <OnBoard
              key={`o${active.id}`}
              frame={active}
              frames={frames}
              viewport={current}
              revision={view.revision}
              begin={gestures.pressFrame}
              undo={() => step('undo')}
              redo={() => step('redo')}
              made={made}
              range={range}
              setRange={(next) => pickCells(active, next)}
              issue={setIssue}
              can={can}
              send={send}
            />
          ) : null}
          {isStill ? (
            <KanbanButtons
              frames={frames}
              blocked={blocked}
              viewport={current}
              tell={tell}
              can={can}
              send={send}
              write={write}
            />
          ) : null}
          {isStill && free(active) && active.id === pasted ? (
            <SplitOffer
              frame={active}
              frames={frames}
              viewport={current}
              can={can}
              split={({ box, count, edits }) => {
                if (!board.insert(edits, `Make ${count} notes`)) return
                setPasted(undefined)
                reveal(box)
              }}
            />
          ) : null}
          {cropped === undefined || crops === undefined ? null : (
            <CropOnBoard key={`c${cropped.frame.id}`} frame={cropped.frame} viewport={current} {...crops} />
          )}
          <DropLine mark={gestures.mark} viewport={current} />
          <ChartTip tip={tip} viewport={current} />
          <Guides viewport={current} area={gestures.area} guides={gestures.guides} />
          <Loop points={gestures.loop} viewport={current} />
          {/* Under the field, so that one can go on writing while the tool stays out. */}
          {putting !== undefined && can('addFrame') ? (
            <PlacePad
              key={tool}
              kind={putting}
              frames={frames}
              blocked={blocked}
              inSight={framesInSight}
              theme={view.reader.theme}
              viewport={current}
              grid={grid}
              isFixed={tool === 'note' && privateNotes() !== undefined}
              place={(box) => {
                if (typeof putting === 'string') placeWithTool(putting, box)
                else if (putting.put(box)) setTool('select')
              }}
            />
          ) : null}
          {written === undefined ? null : written.formula !== undefined ? (
            <EditFormula
              key={written.id}
              frame={written}
              viewport={current}
              done={(edits) => {
                setWriting(undefined)
                focusCanvas()
                if (edits.length > 0) send(edits, 'Change formula')
              }}
            />
          ) : contentMarks(written) === undefined ? (
            <WritingField
              key={written.id}
              frame={written}
              isOnPaper={paperUnder(shown ?? frames)(written)}
              fonts={fonts}
              viewport={current}
              touches={touches}
              {...onWritten}
              done={(edit) => {
                setWriting(undefined)
                if (draft?.id === written.id) {
                  setDraft(undefined)
                  if (givesWords(edit) && send([...draft.edits, edit], addsA('text'))) select(written.id)
                  return
                }
                // Somebody who writes on a frame that is gone gets a note, and that is not empty.
                const edits =
                  there === undefined ? [edit ?? []].flat() : afterWriting(written, edit, host.view().reader)
                if (edits.length > 0) send(edits, 'Write on a frame')
              }}
            />
          ) : (
            <LabelField
              key={written.id}
              frame={written}
              isOnPaper={paperUnder(shown ?? frames)(written)}
              viewport={current}
              {...onWritten}
              done={(label) => {
                setWriting(undefined)
                if (label !== undefined)
                  send(
                    [
                      there === undefined
                        ? { edit: 'insertNotes', notes: [label], x: written.x, y: written.y }
                        : written.card === undefined
                          ? { edit: 'renameFrame', id: written.id, label }
                          : { edit: 'setCard', id: written.id, title: label },
                    ],
                    'Write on a frame',
                  )
              }}
            />
          )}
          {together === undefined || presenting ? null : (
            <PrivateNotes
              together={together}
              viewport={current}
              touches={touches}
              writing={secret}
              write={(note) => {
                startSecret(note)
                setWriting(undefined)
              }}
            />
          )}
          {(tool === 'line' || tool === 'arrow') && can('connectFrames') ? (
            <LinePad
              kind={tool}
              frames={frames}
              edges={edges}
              blocked={blocked}
              omitted={omitted}
              viewport={current}
              revision={view.revision}
              send={send}
              done={(id) => {
                if (!keepsTool) setTool('select')
                select(id)
              }}
            />
          ) : null}
          {brush !== undefined && can('drawStroke') ? (
            <InkPad
              host={host}
              brush={brush}
              change={ink}
              first={contact}
              begun={() => setContact(undefined)}
              frames={frames}
              blocked={blocked}
              omitted={omitted}
              revision={view.revision}
              viewport={current}
              send={send}
              finish={(message) => {
                if (message !== undefined) setIssue(message)
              }}
            />
          ) : null}
        </div>
        {together === undefined || presenting ? null : (
          <Others
            together={together}
            role={view.role}
            frames={displayed}
            omitted={omitted}
            viewport={current}
            edges={edges}
            chosen={[...chosen]}
            move={({ x, y, zoom }) => setPosition({ center: { x, y }, zoom })}
            issue={setIssue}
            presenting={false}
          />
        )}
        {touches && crops !== undefined ? <CropBar size={size} keep={crops.keep} cancel={crops.cancel} /> : null}
        {touches && isStill && chosen.size > 0 && !presenting && !gestures.isBusy ? (
          <ChosenBar actions={actions} size={size} menu={setMenu} />
        ) : null}
        {presenting || written !== undefined ? null : (
          <PlaceBar
            tool={tool}
            ready={ready}
            touches={touches}
            size={size}
            keep={actions.find(({ id }) => id === 'keepTool')}
            middle={isKind(tool) ? () => add(tool) : readyInMiddle}
            close={() => takeTool('select')}
          />
        )}
        {presenting ? (
          <Presenter
            frames={frames}
            edges={edges}
            fonts={fonts}
            faces={faces}
            together={together}
            role={view.role}
            issue={setIssue}
            tell={tell}
            background={background}
            voice={voice}
            end={() => setPresenting(false)}
          />
        ) : (
          <OverCanvas
            open={over}
            setOpen={setOver}
            actions={actions}
            chosen={chosen}
            map={showsMap}
            view={view}
            frames={frames}
            edges={edges}
            opened={open}
            unfold={setOpen}
            viewport={current}
            size={size}
            center={center}
            fonts={fonts}
            shelf={props.templates}
            can={can}
            send={send}
            add={board.insert}
            look={look}
            select={select}
            goTo={(center) => setPosition({ center, zoom })}
          />
        )}
        {panel && !presenting ? (
          <Properties
            host={host}
            view={view}
            frames={frames}
            edges={edges}
            tell={tell}
            pins={pins}
            commenting={{
              place: { at: remarkAt, says: nameOfPlace(remarkAt) },
              written: () => setRemark(undefined),
              nameOf: ({ comment }) => nameOfPlace(comment.at),
              visit: ({ comment, x, y }) => {
                select(commentedOn(comment))
                reveal({ x, y, width: 0, height: 0 })
              },
            }}
            blocked={blocked}
            active={active}
            chosen={one}
            all={chosen}
            toggle={(id) => choose(toggled(chosen, [id]))}
            count={chosen.size}
            styled={{ frames: openFrames, edges: openEdges }}
            movable={changeable}
            actions={actions}
            tab={tab}
            show={setTab}
            close={room === 'wide' ? undefined : () => setPanel(false)}
            touches={touches}
            can={can}
            send={send}
            select={select}
            choose={(ids) => choose(new Set(ids))}
            reacting={reacts}
            remove={remove}
            duplicate={() => board.duplicate(chosenNow, { x: 20, y: 20 })}
            issue={setIssue}
            say={say}
            crop={crops}
            branch={branch}
            pickBranch={pickBranch}
            shut={shut}
            startCrop={startCrop}
          />
        ) : null}
      </div>
      {menu === undefined ? null : (
        <ContextMenu
          key={`${menu.x}/${menu.y}`}
          at={menu}
          actions={actions}
          hasChosen={chosen.size > 0}
          close={() => setMenu(undefined)}
        />
      )}
      {finding === undefined ? null : (
        <Palette {...palettes[finding]} key={finding} choices={choices} close={() => findIn(undefined)} />
      )}
      <TouchName name={touchNames.name} />
      {showsShortcuts ? <Shortcuts touches={touches} actions={actions} close={() => showShortcuts(false)} /> : null}
    </div>
  )
}
