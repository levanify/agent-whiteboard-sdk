import { branchTree, isRefusal, mapDiagram, type Viewport } from '@agent-whiteboard/engine'
import { type ReactNode, useState } from 'react'
import type { Controls, WorldFrame } from './frame-properties.tsx'

interface Layer {
  readonly frames: readonly WorldFrame[]
  readonly omitted: ReadonlySet<string>
  readonly viewport: Viewport
}
export function MindMaps({ frames, omitted, viewport }: Layer): ReactNode {
  const groups = frames.filter((f) => f.branches !== undefined && !omitted.has(f.id))
  if (groups.length === 0) return null
  const { left, right, top, bottom } = viewport.region
  const region = { left: left - 240, right: right + 240, top: top - 80, bottom: bottom + 80 }
  return (
    <svg width="100%" height="100%" style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}>
      {groups.map((frame) => (
        <g key={frame.id}>
          {mapDiagram(frame, region).map(({ node, preview, path, visible }) => {
            const p = viewport.project({ space: 'world', x: node.x, y: node.y })
            if (isRefusal(p)) return null
            return (
              <g
                key={node.id}
                role={visible ? 'img' : undefined}
                aria-label={visible ? node.label : undefined}
                transform={'translate(' + p.x + ' ' + p.y + ') scale(' + viewport.camera.zoom + ')'}
              >
                {path === undefined ? null : <path d={path} stroke="#496581" strokeWidth={2} fill="none" />}
                {visible ? (
                  <>
                    <title>{node.label}</title>
                    <rect x={-84} y={-26} width={168} height={52} rx={10} fill="#e3eef7" stroke="#496581" />
                    <text x={0} y={4} fontFamily="Arial" fontSize={13} fill="#192738" textAnchor="middle">
                      {preview}
                    </text>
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
export function BranchControls({ frame, can, send, revision }: Options): ReactNode {
  const nodes = branchTree(frame.branches ?? [])
  const add = can('addBranch'),
    move = can('moveBranch')
  const [selected, choose] = useState(''),
    [parent, under] = useState(''),
    [position, place] = useState('0'),
    [label, name] = useState('')
  const current = nodes.find((n) => n.item.id === selected) ?? (add ? undefined : nodes[0])
  const blocked = new Set<string>()
  for (const { item } of nodes)
    if (item.id === current?.item.id || (item.parent !== null && blocked.has(item.parent))) blocked.add(item.id)
  const slot = { id: frame.id, parent: parent === '' ? null : parent, position: Number(position) }
  const siblings = nodes.filter((n) => n.item.parent === slot.parent && current?.item.id !== n.item.id).length
  const title = current ? 'Move branch' : 'Add branch'
  const choices = (exclude: boolean) =>
    nodes
      .filter((n) => !exclude || !blocked.has(n.item.id))
      .map(({ item, depth }) => (
        <option key={item.id} value={item.id}>
          {'· '.repeat(Math.min(depth - 1, 6)) + item.label}
        </option>
      ))
  if (!add && (!move || !current)) return null
  return (
    <form
      className="ao-board-tools"
      onSubmit={(e) => {
        e.preventDefault()
        if (!current && label.trim() === '') return
        const done = send(
          [current ? { edit: 'moveBranch', branch: current.item.id, ...slot } : { edit: 'addBranch', label, ...slot }],
          title,
          revision,
        )
        if (done) {
          name('')
          choose('')
          under('')
          place('0')
        }
      }}
    >
      {move && nodes.length > 0 ? (
        <label>
          Branch
          <select
            aria-label="Choose branch"
            value={current?.item.id ?? ''}
            className="ao-input"
            onChange={(e) => {
              choose(e.currentTarget.value)
              under('')
              place('0')
            }}
          >
            {add ? <option value="">New branch</option> : null}
            {choices(false)}
          </select>
        </label>
      ) : null}
      {current ? null : (
        <label>
          Label
          <input
            className="ao-input"
            aria-label="Branch label"
            required
            maxLength={2048}
            value={label}
            onChange={(e) => name(e.currentTarget.value)}
          />
        </label>
      )}
      <label>
        Under
        <select
          className="ao-input"
          aria-label="Parent branch"
          value={parent}
          onChange={(e) => {
            under(e.currentTarget.value)
            place('0')
          }}
        >
          <option value="">Root</option>
          {choices(true)}
        </select>
      </label>
      <label>
        Position (0–{siblings})
        <input
          type="number"
          aria-label="Branch position"
          className="ao-input"
          min={0}
          max={siblings}
          required
          value={position}
          onChange={(e) => place(e.currentTarget.value)}
        />
      </label>
      <button
        type="submit"
        className="ao-press"
        disabled={current === undefined && (nodes.length >= 1000 || label.trim() === '')}
      >
        {title}
      </button>
    </form>
  )
}
