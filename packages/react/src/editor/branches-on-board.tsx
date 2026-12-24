import { isRefusal, mapDiagram, mapNodes, type Viewport } from '@agent-whiteboard/engine'
import { type KeyboardEvent, type PointerEvent, type ReactNode, useState } from 'react'
import { phrase } from '../language/phrase.ts'
import {
  above,
  afterDeleting,
  boxOf,
  childrenOf,
  type Draft,
  drafted,
  landing,
  moveTo,
  type Node,
  newBranchId,
  placeOf,
  steps,
  towards,
} from './branch-steps.ts'
import type { Box } from './chosen.ts'
import { slackOf } from './fingers.ts'
import type { Controls, WorldFrame } from './frame-properties.tsx'
import { MindMaps } from './mind-map.tsx'
import { notKept, Unsaved } from './unsaved.ts'

type Look = ReturnType<typeof mapDiagram>[number]['look']
interface Pull {
  readonly frame: string
  readonly branch: string
  readonly from: { readonly x: number; readonly y: number }
  readonly by: { readonly x: number; readonly y: number }
  readonly isMoving: boolean
}
interface Input extends Controls {
  readonly frames: readonly WorldFrame[]
  readonly omitted: ReadonlySet<string>
  readonly blocked: ReadonlySet<string>
  readonly chosen: ReadonlySet<string>
  readonly viewport: Viewport
  /** Whether branches can be pressed. While somebody draws or moves the board they cannot. */
  readonly isOpen: boolean
  readonly select: (id: string) => void
  readonly reveal: (box: Box) => void
  /** Told of the branch that has the focus. */
  readonly pick: (branch: string) => void
  /** Folded branches that somebody opened for themselves, and what shuts one again. */
  readonly open: ReadonlySet<string>
  readonly shut: (keys: readonly string[]) => void
  readonly issue: (text: string) => void
}
/** Gives the focus to a branch or its frame, once it is there. */
function goTo(from: Element, frame: string, branch: string | undefined): void {
  const board = from.closest('.ao-board-canvas')
  requestAnimationFrame(() =>
    board
      ?.querySelector<HTMLElement>(branch === undefined ? `[data-frame="${frame}"]` : `[data-branch="${branch}"]`)
      ?.focus({ preventScroll: true }),
  )
}

/** Mind maps, with branches that people press, write on, drag and walk along where they stand. */
export function BranchesOnBoard(props: Input): ReactNode {
  const { frames, omitted, blocked, chosen, viewport, isOpen, can, send, select, reveal, issue, pick, open, shut } =
    props
  const [draft, setDraft] = useState<Draft>(),
    [writing, setWriting] = useState<string>(),
    [pull, setPull] = useState<Pull>(),
    [{ watch, write: remember }] = useState(() => new Unsaved((text) => issue(notKept(text))))
  const shown =
    draft === undefined
      ? frames
      : frames.map((frame) =>
          frame.id === draft.frame ? { ...frame, branches: drafted(frame.branches, draft) } : frame,
        )
  const { zoom } = viewport.camera
  const maps =
    isOpen && can('addBranch') && zoom >= 0.25
      ? shown.filter(
          ({ id, branches, locked }) => branches !== undefined && !locked && !blocked.has(id) && !omitted.has(id),
        )
      : []
  const styleOf = ({ x, y, width, height }: Box) => {
    const at = viewport.project({ space: 'world', x, y })
    return isRefusal(at) ? undefined : { left: at.x, top: at.y, width: width * zoom, height: height * zoom }
  }
  /** Opens a field where a new branch would stand. */
  const start = (frame: WorldFrame, parent: Draft['parent'], position: number) => {
    const next = { frame: frame.id, branch: newBranchId(), parent, position }
    const place = mapNodes({ ...frame, branches: drafted(frame.branches, next) }).find(({ id }) => id === next.branch)
    if (place !== undefined) reveal(boxOf(place))
    if (!chosen.has(frame.id)) select(frame.id)
    setWriting(undefined)
    setDraft(next)
  }
  /** Keeps what was written, and says whether it is on the board. */
  const keep = (frame: WorldFrame, node: Node, label: string): boolean => {
    remember(undefined)
    setDraft(undefined)
    setWriting(undefined)
    if (label.trim() === '' || label === node.label) return draft === undefined
    return draft === undefined
      ? send([{ edit: 'renameBranch', id: frame.id, branch: node.id, label }], 'Rename a branch')
      : send(
          [
            ...foldedOn(draft).map((branch) => ({
              edit: 'styleBranch' as const,
              id: frame.id,
              branch,
              collapsed: false,
            })),
            { edit: 'addBranch', id: frame.id, branch: node.id, parent: draft.parent, position: draft.position, label },
          ],
          'Add a branch',
        )
  }
  /** The branch that a new one hangs on, if it is folded. */
  const foldedOn = ({ frame, parent }: Draft): readonly string[] =>
    (frames.find(({ id }) => id === frame)?.branches ?? []).flatMap(({ id, collapsed }) =>
      collapsed && id === parent ? [id] : [],
    )
  const fold = (frame: WorldFrame, node: Node, collapsed: boolean) => {
    if (collapsed && open.has(`${frame.id}/${node.id}`)) shut([`${frame.id}/${node.id}`])
    else
      send(
        [{ edit: 'styleBranch', id: frame.id, branch: node.id, collapsed }],
        collapsed ? 'Fold a branch' : 'Unfold a branch',
      )
  }
  const field = (frame: WorldFrame, node: Node, look: Look | undefined) => {
    const style = styleOf(boxOf(node))
    if (style === undefined) return null
    const leave = (input: HTMLInputElement, label: string): boolean => {
      input.dataset['done'] = 'yes'
      return keep(frame, node, label)
    }
    return (
      <input
        key={node.id}
        ref={watch}
        autoFocus
        className="ao-branch-name"
        aria-label={draft === undefined ? phrase('Label of the branch') : phrase('Label of the new branch')}
        maxLength={2048}
        defaultValue={node.label}
        style={{
          ...style,
          minWidth: 120,
          fontSize: Math.max(11, 13 * zoom),
          fontFamily: look?.family,
          fontWeight: node.bold === true ? 'bold' : undefined,
          background: look?.fill,
          color: look?.ink,
          colorScheme: 'light',
        }}
        onPointerDown={(event) => event.stopPropagation()}
        onDoubleClick={(event) => event.stopPropagation()}
        onFocus={(event) => event.currentTarget.select()}
        onChange={({ currentTarget: { value } }) => remember(value === node.label ? undefined : value)}
        onBlur={(event) => {
          if (event.currentTarget.dataset['done'] === undefined) leave(event.currentTarget, event.currentTarget.value)
        }}
        onKeyDown={(event) => {
          event.stopPropagation()
          const { key, currentTarget: input } = event
          if (event.nativeEvent.isComposing || !['Enter', 'Tab', 'Escape'].includes(key)) return
          event.preventDefault()
          const isDropped = input.value.trim() === '',
            isKept = leave(input, isDropped ? node.label : input.value)
          if (key === 'Tab' && !event.shiftKey && isKept && !isDropped) {
            // The frame is as shown, with this branch on it already.
            start(frame, node.id, childrenOf(frame.branches, node.id).length)
            return
          }
          if (draft === undefined || isKept) goTo(input, frame.id, node.id)
          // Back to where the new branch would have hung.
          else goTo(input, frame.id, node.parent ?? undefined)
        }}
      />
    )
  }
  const press = (frame: WorldFrame, nodes: readonly Node[], node: Node) => (event: KeyboardEvent<HTMLElement>) => {
    const { key, shiftKey, currentTarget } = event
    if (event.nativeEvent.isComposing || event.ctrlKey || event.metaKey || event.altKey) return
    const done = () => {
      event.preventDefault()
      event.stopPropagation()
    }
    if (key === 'Enter') {
      done()
      start(frame, node.parent, placeOf(nodes, node) + 1)
    } else if (key === 'Tab' && !shiftKey) {
      done()
      start(frame, node.id, childrenOf(frame.branches, node.id).length)
    } else if (key === 'F2' || key === ' ') {
      done()
      setWriting(node.id)
    } else if (key === 'Delete' || key === 'Backspace') {
      done()
      const next = afterDeleting(nodes, node)
      if (send([{ edit: 'deleteBranch', id: frame.id, branch: node.id }], 'Delete a branch'))
        goTo(currentTarget, frame.id, next?.id)
    } else if (key === '-' || key === '+' || key === '=') {
      done()
      const isFolded = node.hides !== undefined
      if (childrenOf(frame.branches, node.id).length > 0 && isFolded !== (key === '-')) fold(frame, node, key === '-')
    } else if (key === 'Escape') {
      done()
      goTo(currentTarget, frame.id, undefined)
    } else if (key.startsWith('Arrow') || key === 'Tab') {
      done()
      const by = steps(node, key)
      if (shiftKey && by !== 0) {
        const position = placeOf(nodes, node) + by,
          edits = moveTo(frame.id, nodes, node, { parent: node.parent, position })
        if (edits.length > 0) send(edits, 'Move a branch')
        return
      }
      const next = key === 'Tab' ? above(nodes, node) : towards(nodes, node, key)
      if (next === undefined) return
      if (next !== null) reveal(boxOf(next))
      goTo(currentTarget, frame.id, next?.id)
    }
  }
  /** Drags a branch to another one, or to another place among them. */
  const dragging = (frame: WorldFrame, nodes: readonly Node[], node: Node) => {
    const isPulled = pull?.branch === node.id
    const read = (event: PointerEvent, from: Pull['from']) => ({ x: event.clientX - from.x, y: event.clientY - from.y })
    return {
      onPointerDown: (event: PointerEvent<HTMLElement>) => {
        if (!event.isPrimary || event.button !== 0 || event.shiftKey) return
        event.stopPropagation()
        event.currentTarget.setPointerCapture(event.pointerId)
        event.currentTarget.focus({ preventScroll: true })
        setPull({
          frame: frame.id,
          branch: node.id,
          from: { x: event.clientX, y: event.clientY },
          by: { x: 0, y: 0 },
          isMoving: false,
        })
      },
      onPointerMove: (event: PointerEvent<HTMLElement>) => {
        if (!isPulled) return
        event.stopPropagation()
        const by = read(event, pull.from)
        setPull({ ...pull, by, isMoving: pull.isMoving || Math.hypot(by.x, by.y) >= slackOf(event.pointerType) })
      },
      onPointerUp: (event: PointerEvent<HTMLElement>) => {
        if (!isPulled) return
        event.stopPropagation()
        setPull(undefined)
        const to = pull.isMoving ? landing(frame, nodes, node, spotOf(node, pull)) : undefined,
          edits = to === undefined ? [] : moveTo(frame.id, frame.branches ?? [], node, to)
        if (edits.length > 0) send(edits, 'Move a branch')
      },
      onPointerCancel: () => setPull(undefined),
      onLostPointerCapture: () => setPull(undefined),
    }
  }
  const spotOf = ({ x, y }: Node, { by }: Pull) => ({ x: x + by.x / zoom, y: y + by.y / zoom })
  const spot = (frame: WorldFrame, nodes: readonly Node[], node: Node) => {
    const style = styleOf(boxOf(node)),
      by = pull?.branch === node.id && pull.isMoving ? pull.by : undefined,
      parts = childrenOf(frame.branches, node.id).length,
      isFolded = node.hides !== undefined
    if (style === undefined) return null
    return (
      <div
        key={node.id}
        className="ao-branch"
        data-way={node.way}
        data-pulled={by === undefined ? undefined : 'yes'}
        style={{ ...style, ...(by === undefined ? {} : { translate: `${by.x}px ${by.y}px` }) }}
      >
        <button
          type="button"
          data-branch={node.id}
          aria-label={node.label}
          aria-expanded={parts === 0 ? undefined : !isFolded}
          aria-description={phrase(
            'Branch of a mind map. Enter adds one after it, Tab one under it, F2 changes its label, minus folds it and plus unfolds it',
          )}
          title={node.label.length > 20 ? node.label : undefined}
          tabIndex={chosen.has(frame.id) ? 0 : -1}
          onFocus={() => {
            pick(node.id)
            if (!chosen.has(frame.id) || chosen.size > 1) select(frame.id)
          }}
          onDoubleClick={(event) => {
            event.stopPropagation()
            setWriting(node.id)
          }}
          onKeyDown={press(frame, nodes, node)}
          {...dragging(frame, nodes, node)}
        />
        {/* The number of a folded branch is drawn with the map, and this lies over it. */}
        <span
          className="ao-branch-tools"
          style={{ margin: 4 * zoom }}
          onPointerDown={(event) => event.stopPropagation()}
          onDoubleClick={(event) => event.stopPropagation()}
        >
          {parts === 0 || !can('styleBranch') ? null : (
            <button
              type="button"
              className="ao-branch-fold"
              tabIndex={-1}
              data-folded={isFolded ? 'yes' : undefined}
              aria-label={
                isFolded
                  ? phrase('Unfold {label}, {hides} hidden', { label: node.label, hides: node.hides })
                  : phrase('Fold {label}', { label: node.label })
              }
              title={isFolded ? phrase('Unfold it') : phrase('Fold it')}
              style={isFolded ? { width: (12 + 8 * String(node.hides).length) * zoom, height: 18 * zoom } : undefined}
              onClick={() => fold(frame, node, !isFolded)}
            >
              {isFolded ? null : '−'}
            </button>
          )}
          <button
            type="button"
            className="ao-branch-more"
            tabIndex={-1}
            aria-label={phrase('Add a branch under {label}', { label: node.label })}
            title={phrase('Add a branch under it')}
            onClick={() => start(frame, node.id, parts)}
          >
            +
          </button>
        </span>
      </div>
    )
  }
  const { left, right, top, bottom } = viewport.region
  return (
    <>
      <MindMaps frames={shown} omitted={omitted} viewport={viewport} />
      {maps.map((frame) => {
        const nodes = mapNodes(frame),
          drawn = mapDiagram(frame, { left, right, top, bottom }),
          seen = new Set(drawn.flatMap(({ node, visible }) => (visible ? [node.id] : [])))
        const pulled =
            pull?.frame === frame.id && pull.isMoving ? nodes.find(({ id }) => id === pull.branch) : undefined,
          to = pulled && pull && landing(frame, nodes, pulled, spotOf(pulled, pull)),
          more = styleOf({ x: frame.x + frame.width, y: frame.y + frame.height, width: 0, height: 0 })
        return (
          // The canvas would take the focus with the press.
          <div key={frame.id} className="ao-branches" onMouseDown={(event) => event.stopPropagation()}>
            {nodes.map((node) =>
              node.id === (draft?.branch ?? writing)
                ? field(frame, node, drawn.find((one) => one.node.id === node.id)?.look)
                : seen.has(node.id)
                  ? spot(frame, nodes, node)
                  : null,
            )}
            {to === undefined ? null : (
              <span className="ao-branch-to" data-line={to.isLine ? 'yes' : undefined} style={styleOf(to.mark)} />
            )}
            {chosen.size === 1 && chosen.has(frame.id) && more !== undefined ? (
              <button
                type="button"
                className="ao-kanban-add ao-branch-first"
                aria-label={
                  frame.label.trim() === ''
                    ? phrase('Add a branch to the mind map')
                    : phrase('Add a branch to {label}', { label: frame.label })
                }
                style={{ left: more.left + 12, top: more.top + 10 }}
                onPointerDown={(event) => event.stopPropagation()}
                onDoubleClick={(event) => event.stopPropagation()}
                onClick={() => start(frame, null, childrenOf(frame.branches, null).length)}
              >
                {phrase('+ Branch')}
              </button>
            ) : null}
          </div>
        )
      })}
    </>
  )
}
