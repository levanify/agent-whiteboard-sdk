import { branchTree, foldedInto, mapDiagram, mapLayouts, mapLines, paletteOf } from '@agent-whiteboard/engine'
import type { ReactNode } from 'react'
import { Press } from '../controls/press.tsx'
import { perLanguage, phrase } from '../language/phrase.ts'
import type { Command, Controls, WorldFrame } from './frame-properties.tsx'
import { accents, Colours } from './style-controls.tsx'

const layoutNames = perLanguage(
  () =>
    ({
      right: phrase('To the right'),
      left: phrase('To the left'),
      both: phrase('To both sides'),
      down: phrase('Down'),
    }) as const,
)
const lineNames = perLanguage(
  () => ({ elbow: phrase('With elbows'), curved: phrase('Curved'), straight: phrase('Straight') }) as const,
)
const listed = <Name extends string>(names: Readonly<Record<Name, string>>, all: readonly Name[]) =>
  all.map((name) => (
    <option key={name} value={name}>
      {names[name]}
    </option>
  ))
const everywhere = { left: -Infinity, right: Infinity, top: -Infinity, bottom: Infinity }
/** The branches that others hang on. */
const foldable = ({ branches = [] }: Pick<WorldFrame, 'branches'>) => {
  const parents = new Set<string | null>(branches.map(({ parent }) => parent))
  return branches.filter(({ id }) => parents.has(id))
}

interface Input extends Controls {
  readonly frame: WorldFrame
  /** The branch that was pressed last, on the board or in this list. */
  readonly branch: string | undefined
  readonly pick: (branch: string | undefined) => void
  /** Folds again what this person has open, such as `b_1/n_2`. */
  readonly shut: (keys: readonly string[]) => void
}
/** Which way a mind map grows and its lines, and how one branch or all of them look. */
export function MapLook({ frame, branch: asked, pick, shut, can, send }: Input): ReactNode {
  const { id, mapStyle } = frame,
    branches = frame.branches ?? []
  if (branches.length === 0 || !can('setMindMap') || !can('styleBranch')) return null
  const branch = branches.find((one) => one.id === asked),
    some = branch === undefined ? branches : [branch],
    folds = foldable(frame).filter((one) => some.includes(one)),
    usual = paletteOf(frame.style).branch.stroke,
    open = branches.map(({ collapsed: _, ...one }) => one),
    isBold = some.every(({ bold }) => bold === true)
  // A branch without a colour has that of the one it hangs on.
  const drawn = new Map(
      mapDiagram({ ...frame, branches: open }, everywhere).map(({ node, look }) => [node.id, look.stroke]),
    ),
    colours = new Set(some.map((one) => drawn.get(one.id) ?? usual))
  const change = (set: Omit<Extract<Command, { edit: 'styleBranch' }>, 'edit' | 'id' | 'branch'>, says: string) =>
    send([{ edit: 'styleBranch', id, ...(branch === undefined ? {} : { branch: branch.id }), ...set }], says)
  return (
    <div className="ao-board-fields" role="group" aria-label={phrase('Mind map')}>
      <label>
        {phrase('Grows')}
        <select
          className="ao-input"
          aria-label={phrase('Which way the mind map grows')}
          value={mapStyle?.layout ?? 'right'}
          onChange={({ currentTarget: { value } }) => {
            const layout = mapLayouts.find((one) => one === value)
            if (layout !== undefined) send([{ edit: 'setMindMap', id, layout }], 'Lay out a mind map')
          }}
        >
          {listed(layoutNames, mapLayouts)}
        </select>
      </label>
      <label>
        {phrase('Lines')}
        <select
          className="ao-input"
          aria-label={phrase('Lines of the mind map')}
          value={mapStyle?.line ?? 'elbow'}
          onChange={({ currentTarget: { value } }) => {
            const line = mapLines.find((one) => one === value)
            if (line !== undefined) send([{ edit: 'setMindMap', id, line }], 'Change the lines of a mind map')
          }}
        >
          {listed(lineNames, mapLines)}
        </select>
      </label>
      <label>
        {phrase('Look of@branches')}
        <select
          className="ao-input"
          aria-label={phrase('Branches to change')}
          value={branch?.id ?? ''}
          onChange={({ currentTarget: { value } }) => pick(value === '' ? undefined : value)}
        >
          <option value="">{phrase('All branches')}</option>
          {branchTree(branches).map(({ item, depth }) => (
            <option key={item.id} value={item.id}>
              {'· '.repeat(Math.min(depth - 1, 6)) + item.label.slice(0, 60)}
            </option>
          ))}
        </select>
      </label>
      <Colours
        says={phrase('Branch colour')}
        value={(colours.size === 1 ? [...colours][0] : undefined) ?? usual}
        choices={accents}
        pick={(next) => change({ colour: next }, 'Colour branches')}
      />
      {some.some((one) => one.colour !== undefined) ? (
        <Press
          says={phrase('Usual colour')}
          look="plain"
          onPress={() => change({ colour: null }, 'Take the colour away')}
        />
      ) : null}
      <label className="ao-row">
        <span>{phrase('Bold')}</span>
        <input
          type="checkbox"
          aria-label={phrase('Bold branches')}
          checked={isBold}
          onChange={() => change({ bold: !isBold }, 'Change the letters of branches')}
        />
      </label>
      {folds.some(({ collapsed }) => collapsed !== true) ? (
        <Press
          says={branch === undefined ? phrase('Fold all') : phrase('Fold')}
          look="plain"
          onPress={() => {
            shut(folds.map((one) => `${id}/${one.id}`))
            change({ collapsed: true }, 'Fold branches')
          }}
        />
      ) : null}
      {(branch === undefined ? foldedInto(branches).size > 0 : branch.collapsed === true) ? (
        <Press
          says={branch === undefined ? phrase('Unfold all') : phrase('Unfold')}
          look="plain"
          onPress={() => change({ collapsed: false }, 'Unfold branches')}
        />
      ) : null}
    </div>
  )
}
