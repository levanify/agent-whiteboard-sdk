import { branchTree, isRefusal, mapDiagram, type Viewport } from '@agent-whiteboard/engine'
import type { ReactNode } from 'react'
import { useModel } from '../controls/hooks/use-model.ts'
import { phrase } from '../language/phrase.ts'
import { begin, currentIn, type Message, mostBranches, othersUnder, update } from './branch-model.ts'
import type { Controls, WorldFrame } from './frame-properties.tsx'
import { onCanvas } from './on-canvas.ts'

interface Layer {
  readonly frames: readonly WorldFrame[]
  readonly omitted: ReadonlySet<string>
  readonly viewport: Viewport
  /** Draws also what is not on the screen, for a slide that moves. */
  readonly isWhole?: boolean
}
const everything = { left: -Infinity, right: Infinity, top: -Infinity, bottom: Infinity }
export function MindMaps({ frames, omitted, viewport, isWhole }: Layer): ReactNode {
  const groups = frames.filter((f) => f.branches !== undefined && !omitted.has(f.id))
  if (groups.length === 0) return null
  const { left, right, top, bottom } = viewport.region
  const region =
    isWhole === true ? everything : { left: left - 240, right: right + 240, top: top - 80, bottom: bottom + 80 }
  return (
    <svg
      width="100%"
      height="100%"
      style={{ position: 'absolute', inset: 0, overflow: 'visible', pointerEvents: 'none' }}
    >
      {groups.map((frame) => (
        <g key={frame.id}>
          {mapDiagram(frame, region).map(({ node, preview, path, visible, look, badge }) => {
            const { fill, stroke, ink, family, onStroke } = look,
              p = viewport.project({ space: 'world', x: node.x, y: node.y })
            if (isRefusal(p)) return null
            return (
              <g
                key={node.id}
                role={visible ? 'img' : undefined}
                aria-label={
                  visible
                    ? badge === undefined
                      ? node.label
                      : phrase('{label}, {hidden} folded', { label: node.label, hidden: badge.says })
                    : undefined
                }
                transform={'translate(' + p.x + ' ' + p.y + ') scale(' + viewport.camera.zoom + ')'}
              >
                {path === undefined ? null : <path d={path} stroke={onCanvas(stroke)} strokeWidth={2} fill="none" />}
                {visible ? (
                  <>
                    <title>{node.label}</title>
                    <rect x={-84} y={-26} width={168} height={52} rx={10} fill={fill} stroke={stroke} />
                    <text
                      x={0}
                      y={4}
                      fontFamily={family}
                      fontSize={13}
                      fontWeight={node.bold === true ? 'bold' : undefined}
                      fill={ink}
                      textAnchor="middle"
                    >
                      {preview}
                    </text>
                    {badge === undefined ? null : (
                      <>
                        <rect {...badge.box} fill={stroke} />
                        <text
                          x={badge.x}
                          y={badge.y + 4}
                          fontFamily={family}
                          fontSize={12}
                          fill={onStroke}
                          textAnchor="middle"
                        >
                          {badge.says}
                        </text>
                      </>
                    )}
                  </>
                ) : null}
              </g>
            )
          })}
        </g>
      ))}
    </svg>
  )
}

interface Options extends Controls {
  readonly revision: number
  readonly frame: WorldFrame
}
/** Adds a branch, or changes one: its label, what it hangs on and its place there. */
export function BranchControls({ frame, can, send, revision }: Options): ReactNode {
  const branches = frame.branches ?? [],
    nodes = branchTree(branches),
    { id } = frame
  const add = can('addBranch'),
    mayChange = can('moveBranch') && can('renameBranch')
  const [model, change] = useModel(begin, update)
  const { parent, position, label } = model,
    current = currentIn(model, branches),
    siblings = othersUnder(model, branches)
  const dispatch = (message: Message) => {
    for (const { edits, says } of change(message)) if (send(edits, says, revision)) dispatch({ _tag: 'Done' })
  }
  // A branch cannot hang on itself or on what hangs on it.
  const blocked = new Set<string>()
  for (const { item } of nodes)
    if (item.id === current?.id || (item.parent !== null && blocked.has(item.parent))) blocked.add(item.id)
  const choices = (exclude: boolean) =>
    nodes
      .filter((n) => !exclude || !blocked.has(n.item.id))
      .map(({ item, depth }) => (
        <option key={item.id} value={item.id}>
          {'· '.repeat(Math.min(depth - 1, 6)) + item.label}
        </option>
      ))
  if (!add) return null
  return (
    <form
      className="ao-board-tools"
      onSubmit={(e) => {
        e.preventDefault()
        dispatch({ _tag: 'Submitted', id, branches })
      }}
    >
      {mayChange && nodes.length > 0 ? (
        <label>
          {phrase('Branch')}
          <select
            aria-label={phrase('Choose branch')}
            value={current?.id ?? ''}
            className="ao-input"
            onChange={(e) => dispatch({ _tag: 'Picked', id: e.currentTarget.value, branches })}
          >
            <option value="">{phrase('New branch')}</option>
            {choices(false)}
          </select>
        </label>
      ) : null}
      <label>
        {phrase('Label')}
        <input
          className="ao-input"
          aria-label={phrase('Branch label')}
          required
          maxLength={2048}
          value={label}
          onChange={(e) => dispatch({ _tag: 'LabelWritten', label: e.currentTarget.value })}
        />
      </label>
      <label>
        {phrase('Under')}
        <select
          className="ao-input"
          aria-label={phrase('Parent branch')}
          value={parent}
          onChange={(e) => dispatch({ _tag: 'ParentPicked', parent: e.currentTarget.value })}
        >
          <option value="">{phrase('Root@branch')}</option>
          {choices(true)}
        </select>
      </label>
      <label>
        {phrase('Position (0–{siblings})', { siblings })}
        <input
          type="number"
          aria-label={phrase('Branch position')}
          className="ao-input"
          min={0}
          max={siblings}
          required
          value={position}
          onChange={(e) => dispatch({ _tag: 'PositionWritten', position: e.currentTarget.value })}
        />
      </label>
      <button
        type="submit"
        className="ao-press"
        disabled={label.trim() === '' || (current === undefined && nodes.length >= mostBranches)}
      >
        {current === undefined ? 'Add branch' : 'Change branch'}
      </button>
      {current && can('deleteBranch') ? (
        <button type="button" className="ao-press" onClick={() => dispatch({ _tag: 'Deleted', id, branches })}>
          {phrase('Delete branch')}
        </button>
      ) : null}
    </form>
  )
}
