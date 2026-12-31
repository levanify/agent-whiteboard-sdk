import {
  atLeast,
  type BoardReader,
  type Box,
  boards,
  type Connector,
  commentedOn,
  type Difference,
  drawnExtent,
  type FileHost,
  type FileView,
  type FontBook,
  framesOf,
  isRefusal,
  opened,
  placeIndex,
  type Refusal,
  type SpatialIndex,
  scene,
  type Viewport,
  viewport,
} from '@agent-whiteboard/engine'
import { RegistryProvider } from '@effect/atom-react'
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
import { herald } from '../controls/herald.ts'
import { keepsFocus } from '../controls/hooks/keep-focus.ts'
import { isTouchFirst, pointIn } from '../controls/hooks/place.ts'
import { useRead } from '../controls/hooks/use-file.ts'
import { useModel } from '../controls/hooks/use-model.ts'
import { usePart } from '../controls/hooks/use-part.ts'
import { Spoken } from '../controls/spoken.tsx'
import { perLanguage, phrase } from '../language/phrase.ts'
import { reasonOf } from '../language/refusals.ts'
import { language } from '../language/speaking.ts'
import type { Together } from '../together.ts'
import type { ActionId } from './actions.ts'
import type { Ready } from './aiming.ts'
import { boardActions } from './board-actions.ts'
import { type BoardChange, type BoardHandle, type OwnButton, onlyReading, pictureOf, watching } from './board-handle.ts'
import { BranchesOnBoard } from './branches-on-board.tsx'
import { watchingCanvas } from './canvas-ref.ts'
import { DropLine, KanbanButtons } from './cards.tsx'
import { turnOf } from './changes.ts'
import { ChartTip, tipAt } from './chart-editor.tsx'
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
import { boardPlace, placeName } from './comment-place.ts'
import { CommentPins, type Pin } from './comments.tsx'
import { ConnectorLayer } from './connectors.tsx'
import { ContextMenu } from './context-menu.tsx'
import { DifferenceMarks } from './difference-marks.tsx'
import { secretly, useActing } from './editor-acts.ts'
import { focusing } from './editor-commands.ts'
import { useDoing } from './editor-doing.ts'
import { step, useSending } from './editor-edits.ts'
import { begin, type Model, viewOf } from './editor-model.ts'
import { update } from './editor-update.ts'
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
import { mapMemory } from './minimap.tsx'
import { follow } from './news.ts'
import { SplitOffer } from './notes-form.tsx'
import { OnBoard } from './on-board.tsx'
import { paperUnder } from './on-canvas.ts'
import { type Reacting, reacting } from './on-frame.tsx'
import { Others } from './others.tsx'
import { frameUnder, Outlines } from './outlines.tsx'
import { OverCanvas } from './over-canvas.tsx'
import { type Choice, Palette } from './palette.tsx'
import { goToPart, homeOf } from './parts.ts'
import { usePasting } from './pasting.ts'
import { CropBar, type CropControls, CropOnBoard } from './picture-crop.tsx'
import { cropped as croppedEdits, isSamePicture } from './picture-steps.ts'
import { PlaceBar, PlacePad } from './place-tool.tsx'
import { Presenter } from './presenter.tsx'
import { PrivateNotes } from './private-notes.tsx'
import { Properties } from './properties.tsx'
import { hasRoomForMap, roomNow, useRoom } from './room.ts'
import { RotateHandle } from './rotate-handle.tsx'
import { Dots, Selection } from './selection.tsx'
import { Shortcuts } from './shortcuts.tsx'
import { connecting, facing, isKind, roomFor } from './steps.ts'
import { styleClipboard } from './style-clipboard.ts'
import { chosenCells } from './table-range.ts'
import { type Telling, telling } from './telling.ts'
import { Toolbar } from './toolbar.tsx'
import type { Tool } from './tools.ts'
import { TouchName, useTouchNames } from './touch-names.tsx'
import { useDispatch } from './use-dispatch.ts'
import { workActions } from './work-actions.ts'
import { around as roomAround, spotOf, World } from './world.tsx'
import { wordless } from './writing-look.ts'
import { useWritten, WrittenOn } from './written-on.tsx'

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
const paintBoxes = (frames: Canvas['frames']) =>
  frames.flatMap(({ id, paint }) => (paint === null ? [] : [{ id, ...spotOf(paint) }]))
type Spot = ReturnType<typeof paintBoxes>[number]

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
  // Each editor has its own atoms, and new ones when a link goes to another place.
  return (
    <RegistryProvider key={view.goTo?.turn ?? 0}>
      <FrameCanvas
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
    </RegistryProvider>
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
/** All that is on the board now, or nothing if it is empty. */
function wholeOf(host: Host): Box | undefined {
  const { reader } = host.view(),
    frames = scene(reader),
    edges = [...reader.edges.values()]
  return extentAmong(frames, edges, { frames, edges })
}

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

// The React compiler keeps what a hook gives back, and without a hook in it only if it says so. The same lines inside
// the canvas would be worked out again for every press, and then all frames would be drawn again too.
/** What is chosen, and what of it this person can change. */
function useChoice(selected: Chosen, { frames, edges, byId, blocked }: Canvas) {
  'use memo'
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
  return { chosen, chosenNow, openEdges, openFrames, changeable, one, active }
}
/** What is in sight from where the model looks, and what does not show at all. */
function useSight({ sight, size, presenting }: Model, { frames, index }: Canvas) {
  'use memo'
  const camera = viewport({ ...sight, ...size })
  // The hooks of the canvas have to run even when there is nowhere to look from.
  const current = viewOf({ sight, size })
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
  const [model, change] = useModel(
    () =>
      begin({
        ...{ destination, isLost, touches: isTouchFirst(), panel: roomNow() === 'wide' },
        center: middleOf(destination, props) ?? middle(frames[0]),
        hasFingers: matchMedia('(any-pointer: coarse)').matches,
        showsMap: hasRoomForMap() && mapMemory.read(),
      }),
    update,
    true,
  )
  const { size, tool, keepsTool, pens, contact, ready, holdsSpace, grid, touches, presenting, adds, cells } = model,
    { writing, draft, secret, pasted, crop, panel, tab, remark, over, showsMap, menu, finding, form } = model
  const { chosen, chosenNow, openEdges, openFrames, changeable, one, active } = useChoice(model.chosen, props)
  const canvas = useId()
  const [voice] = useState(herald),
    { say, region: heard } = voice
  const [keepFocus] = useState(() => keepsFocus(homeOf))
  const { camera, current, omitted, inSight, near, nearby } = useSight(model, props)
  const room = useRoom(),
    isPhone = room === 'phone',
    touchNames = useTouchNames()
  const [focus] = useState(() => focusing(canvas)),
    dispatch = useDispatch(change, { focus, say, together, onChosen })
  const pickBranch = (branch: string | undefined) => dispatch({ _tag: 'BranchPicked', branch })
  const issue = (says: string | undefined) => dispatch({ _tag: 'Refused', says }),
    putToolAway = () => dispatch({ _tag: 'ToolPutAway' })
  const shut = (keys: readonly string[]) => setOpen(new Set([...open].filter((key) => !keys.includes(key))))
  const reacts = reacting(
    host,
    view.me?.id,
    view.closed === undefined && atLeast(view.role, 'commenter') && view.me !== undefined,
    issue,
  )
  const [mouse] = useState(watchMouse)
  const [news] = useState(() => (place: HTMLElement | null) => {
    if (place === null) return undefined
    const nameOf = (id: string) => {
      const { reader } = host.view()
      return telling(scene(reader), []).called(id)
    }
    return follow({ host, together, nameOf, say })
  })
  const [measure] = useState(() => watchingCanvas(dispatch, () => wholeOf(host), destination === undefined || isLost))
  const { zoom, center } = current.camera,
    { roots } = chosenNow
  const free = (frame: WorldFrame | undefined): frame is WorldFrame =>
    frame !== undefined && !frame.locked && !blocked.has(frame.id)
  const range = active !== undefined && cells?.table === active.id ? cells.range : undefined,
    table = active?.matrix?.plot === undefined ? active?.matrix : undefined,
    inCells = range && active && table && chosenCells(active.id, table, range)
  const can: Controls['can'] = () => !presenting && view.closed === undefined && atLeast(view.role, 'editor')
  const startSecret = secretly(dispatch, isPhone),
    send = useSending({ host, together, can, say, called: tell.called, issue, startSecret })
  const acts = useActing({
    ...{ host, together, frames, byId, blocked, chosen, touches, isPhone, focus, dispatch, can, send },
    revision: view.revision,
    placeOf: (id) => middleOf(id, props),
  })
  const { choose, select, goTo, write, made, startCrop } = acts
  const undoOr = (way: 'undo' | 'redo') => step(host, way, say)
  const look = (box: Box) => dispatch({ _tag: 'Looked', box }),
    reveal = (box: Box) => dispatch({ _tag: 'Revealed', box })
  const remarkAt =
    remark !== undefined && remark.on === one
      ? remark.at
      : active !== undefined
        ? `${active.id}/1/0`
        : (one ?? boardPlace(center))
  const nameOfPlace = (at: string): string => placeName(at, tell, edges)
  const navigate = (next: Viewport | Refusal) => {
    if (isRefusal(next)) issue(reasonOf(next))
    else dispatch({ _tag: 'Went', to: { center: next.camera.center, zoom: next.camera.zoom } })
  }
  const fit = () => {
    const box = wholeOf(host)
    if (box !== undefined) dispatch({ _tag: 'Fitted', box, most: 1.5 })
  }
  const chosenBox = () =>
    extentAmong(
      frames.filter((frame) => chosen.has(frame.id)),
      edges.filter((edge) => chosen.has(edge.id)),
      { frames, edges },
    )
  const togglePanel = () => dispatch({ _tag: 'PanelTurned', box: isPhone && !panel ? chosenBox() : undefined })
  const zoomToChosen = () => {
    const box = chosenBox()
    if (box !== undefined) dispatch({ _tag: 'Fitted', box, most: 2 })
  }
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
  const keepCrop =
    cropped &&
    (() => {
      const edits = croppedEdits(cropped.frame, cropped.now)
      dispatch({ _tag: 'CropEnded' })
      if (edits.length > 0) send(edits, 'Crop picture')
    })
  const crops: CropControls | undefined = cropped &&
    keepCrop && {
      now: cropped.now,
      set: (next) => dispatch({ _tag: 'Cropped', crop: next }),
      keep: keepCrop,
      cancel: () => dispatch({ _tag: 'CropEnded' }),
    }
  /** Lets people point to where it goes. */
  const aim = (next: Ready) => dispatch({ _tag: 'Aimed', ready: next })
  const readyInMiddle = () => {
    if (ready?.middle() === true) putToolAway()
  }
  const resizable: Picked = { ...changeable, roots: resizableOf(changeable.roots, frames, chosen.size) }
  const remove = () => acts.remove(changeable, openEdges, roots.length > 0)
  const worldAt = (
    event: { readonly clientX: number; readonly clientY: number },
    box: Element | null = document.getElementById(canvas),
  ): Point => {
    const world = box === null ? undefined : current.unproject({ ...pointIn(box, event), space: 'pixel' })
    return world === undefined || isRefusal(world) ? center : { x: world.x, y: world.y }
  }
  const frameAt = ({ x, y }: Point) => frames.findLast((frame) => isOn(frame, { x, y }) && !omitted.has(frame.id))

  const board = usePasting({
    ...{ host, send, issue, look, onFiles },
    choose: (added) => {
      choose(added)
      focus.onAdded(added)
    },
    wrote: (id) => dispatch({ _tag: 'Pasted', id }),
  })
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
        ? (contact) => dispatch({ _tag: 'PenTouched', contact })
        : undefined,
    grid,
    can,
    send,
    choose,
    navigate,
    duplicate: (what, by, joins) => board.duplicate(what, by, joins),
  })
  const pasteAt = (): Point => {
    const at = mouse.at()
    return at === undefined ? center : worldAt(at)
  }
  const takeTool = (next: Tool) => dispatch({ _tag: 'ToolTaken', tool: next })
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
    useDoing({
      ...{ acts, board, dispatch, send, frames, edges, chosen, chosenNow, changeable, openFrames, remove, one, active },
      ...{ inCells, menu, adds, center, worldAt, pasteAt, heldStyle, aim, keepCrop, linkTo, step: undoOr },
      ...{ isFree: free(active), fit, zoomToChosen, togglePanel },
    }),
    props.without,
  )
  const there = writing === secret?.id ? undefined : writing === draft?.id ? draft?.frame : byId.get(writing ?? ''),
    written = useWritten(there, writing)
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
      else dispatch({ _tag: 'ZoomSet', zoom: to })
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
    holdSpace: () => dispatch({ _tag: 'SpaceHeld', holds: true }),
    placeInMiddle: isKind(tool) ? () => acts.add(tool, center) : tool === 'ready' ? readyInMiddle : undefined,
    goTo,
    goToPart: (isBack) => goToPart(document.getElementById(canvas), isBack),
    escape: (isOnCanvas) => {
      if (gestures.isBusy) gestures.cancel()
      else dispatch({ _tag: 'Escaped', isCropping: cropped !== undefined, isOnCanvas, was: chosen })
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
      if (id === undefined && can('addFrame'))
        acts.place('note', roomFor('note', worldAt(event, event.currentTarget), []))
      return
    }
    // The first double-click on a group goes inside it, the next one writes.
    if (chosen.size > 1 && groupMates(frame, frames).length > 1) select(frame.id)
    else if (free(frame) && can('renameFrame') && frame.artwork === undefined && frame.matrix === undefined)
      acts.startWriting(frame.id)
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
    dispatch({ _tag: 'MenuTurned', at: { x: event.clientX, y: event.clientY, isHeld: !event.isTrusted } })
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
  const ink = (next: typeof brush) => dispatch({ _tag: 'BrushTaken', brush: next })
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
        if (event.pointerType !== 'pen') dispatch({ _tag: 'Pressed', touches: event.pointerType === 'touch' })
        touchNames.listeners.onPointerDownCapture(event)
      }}
      data-bar={brush !== undefined || form === 'link' || form === 'notes' || undefined}
      data-finds={over === 'find' || undefined}
      data-map={(showsMap && !presenting) || undefined}
      onKeyDown={press}
      onKeyUp={(event) => {
        if (event.key !== ' ' || !holdsSpace) return
        dispatch({ _tag: 'SpaceHeld', holds: false })
        event.preventDefault()
      }}
      onBlur={() => dispatch({ _tag: 'SpaceHeld', holds: false })}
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
        scale={(by) => dispatch({ _tag: 'Scaled', by })}
        resetZoom={() => dispatch({ _tag: 'ZoomSet', zoom: 1 })}
        fit={fit}
        togglePanel={togglePanel}
        actions={actions}
        buttons={buttons}
        form={form}
        setForm={(next) => dispatch({ _tag: 'FormTurned', form: next })}
      />
      {model.wrong === undefined ? null : (
        <p key={model.wrong.turn} className="ao-wrong" role="alert">
          {model.wrong.says}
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
            dispatch({ _tag: 'TipMoved', tip: undefined })
            // A field in the panel keeps its words when it is left, and what is pressed here can take the field away.
            const field = document.activeElement
            if (field instanceof HTMLElement && isTyping(field) && !event.currentTarget.contains(field)) field.blur()
            // A press beside the picture keeps the crop, as it does with writing.
            if (event.target instanceof Element && event.target.closest('.ao-cropping') === null) keepCrop?.()
            gestures.canvas.onPointerDownCapture(event)
          }}
          onPointerMove={(event) => {
            mouse.goes({ clientX: event.clientX, clientY: event.clientY })
            gestures.canvas.onPointerMove(event)
            const at = worldAt(event, event.currentTarget)
            const next = gestures.isBusy ? undefined : tipAt(frameAt(at), at)
            dispatch({ _tag: 'TipMoved', tip: next })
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
            dispatch({ _tag: 'TipMoved', tip: tipAt(frameAt(at), at) })
          }}
          onPointerLeave={(event) => {
            mouse.goes(undefined)
            if (event.pointerType === 'mouse') dispatch({ _tag: 'TipMoved', tip: undefined })
          }}
          onMouseDown={(event) => {
            if (isTyping(event.target)) return
            // The canvas has the focus and not the frame, which can go out of sight and take it along.
            event.preventDefault()
            focus.onCanvas()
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
            issue={issue}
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
            writing={model.line}
            write={(line) => dispatch({ _tag: 'LineWritten', line })}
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
                dispatch({ _tag: 'CommentsShown' })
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
                      grow={(side) => acts.grow(active, side)}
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
              undo={() => undoOr('undo')}
              redo={() => undoOr('redo')}
              made={made}
              range={range}
              setRange={(next) => acts.pickCells(active, next, range !== undefined)}
              issue={issue}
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
                dispatch({ _tag: 'Pasted', id: undefined })
                reveal(box)
              }}
            />
          ) : null}
          {cropped === undefined || crops === undefined ? null : (
            <CropOnBoard key={`c${cropped.frame.id}`} frame={cropped.frame} viewport={current} {...crops} />
          )}
          <DropLine mark={gestures.mark} viewport={current} />
          <ChartTip tip={model.tip} viewport={current} />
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
              isFixed={tool === 'note' && (together?.view().meeting.round ?? null) !== null}
              place={(box) => {
                if (typeof putting === 'string') acts.placeWithTool(putting, box)
                else if (putting.put(box)) putToolAway()
              }}
            />
          ) : null}
          {written === undefined ? null : (
            <WrittenOn
              key={written.id}
              frame={written}
              isGone={there === undefined}
              isOnPaper={paperUnder(shown ?? frames)(written)}
              draft={draft}
              host={host}
              fonts={fonts}
              viewport={current}
              touches={touches}
              can={can}
              send={send}
              dispatch={dispatch}
              select={select}
              focusCanvas={focus.onCanvas}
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
                dispatch({ _tag: 'WritingEnded' })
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
                dispatch({ _tag: 'ToolUsed' })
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
              begun={() => dispatch({ _tag: 'InkBegan' })}
              frames={frames}
              blocked={blocked}
              omitted={omitted}
              revision={view.revision}
              viewport={current}
              send={send}
              finish={(message) => {
                if (message !== undefined) issue(message)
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
            move={({ x, y, zoom }) => dispatch({ _tag: 'Went', to: { center: { x, y }, zoom } })}
            issue={issue}
            presenting={false}
          />
        )}
        {touches && crops !== undefined ? <CropBar size={size} keep={crops.keep} cancel={crops.cancel} /> : null}
        {touches && isStill && chosen.size > 0 && !presenting && !gestures.isBusy ? (
          <ChosenBar actions={actions} size={size} menu={(at) => dispatch({ _tag: 'MenuTurned', at })} />
        ) : null}
        {presenting || written !== undefined ? null : (
          <PlaceBar
            tool={tool}
            ready={ready}
            touches={touches}
            size={size}
            keep={actions.find(({ id }) => id === 'keepTool')}
            middle={isKind(tool) ? () => acts.add(tool, center) : readyInMiddle}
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
            issue={issue}
            tell={tell}
            background={background}
            voice={voice}
            end={() => dispatch({ _tag: 'PresentingEnded' })}
          />
        ) : (
          <OverCanvas
            open={over}
            setOpen={(next) => dispatch({ _tag: 'OverTurned', over: next })}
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
            goTo={(on) => dispatch({ _tag: 'Centred', on })}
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
              written: () => dispatch({ _tag: 'CommentWritten' }),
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
            show={(next) => dispatch({ _tag: 'TabShown', tab: next })}
            close={room === 'wide' ? undefined : () => dispatch({ _tag: 'PanelClosed' })}
            touches={touches}
            can={can}
            send={send}
            select={select}
            choose={(ids) => choose(new Set(ids))}
            reacting={reacts}
            remove={remove}
            duplicate={() => board.duplicate(chosenNow, { x: 20, y: 20 })}
            issue={issue}
            say={say}
            crop={crops}
            branch={model.branch}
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
          close={() => dispatch({ _tag: 'MenuTurned', at: undefined })}
        />
      )}
      {finding === undefined ? null : (
        <Palette
          {...palettes[finding]}
          key={finding}
          choices={choices}
          close={() => dispatch({ _tag: 'FindingTurned', what: undefined })}
        />
      )}
      <TouchName name={touchNames.name} />
      {model.showsShortcuts ? (
        <Shortcuts
          touches={touches}
          actions={actions}
          close={() => dispatch({ _tag: 'ShortcutsTurned', shows: false })}
        />
      ) : null}
    </div>
  )
}
