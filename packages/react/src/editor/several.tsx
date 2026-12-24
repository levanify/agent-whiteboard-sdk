import type { Connector } from '@agent-whiteboard/engine'
import type { ReactNode } from 'react'
import { IconPress, Press } from '../controls/press.tsx'
import { phrase } from '../language/phrase.ts'
import { type Action, type ActionId, pick } from './actions.ts'
import { isTurnable, type Picked } from './chosen.ts'
import type { Controls, WorldFrame } from './frame-properties.tsx'
import { LayOut } from './lay-out.tsx'
import { LineStyle } from './line-style.tsx'
import { PlaceControls } from './place-controls.tsx'
import { StyleControls } from './style-controls.tsx'

interface Input extends Controls {
  readonly count: number
  /** Without the locked ones, which cannot be styled. */
  readonly frames: readonly WorldFrame[]
  readonly edges: readonly Connector[]
  readonly movable: Picked
  /** Everything on the board. */
  readonly all: readonly WorldFrame[]
  readonly actor: string | undefined
  readonly revision: number
  readonly actions: readonly Action[]
}
/** The panel for several frames and connectors at once. */
export function Several(props: Input): ReactNode {
  const { count, frames, edges, actor, revision, actions, can, send } = props
  const [frame, ...others] = frames,
    [edge, ...lines] = edges
  const words = (...ids: readonly ActionId[]) =>
    pick(actions, ...ids).map((action) => (
      <Press key={action.id} says={action.says} off={action.off === true} onPress={action.run} />
    ))
  const icons = (...ids: readonly ActionId[]) =>
    pick(actions, ...ids).map(({ id, icon, says, off, run }) =>
      icon === undefined ? null : <IconPress key={id} icon={icon} says={says} off={off === true} onPress={run} />,
    )
  return (
    <>
      <div className="ao-panel-part">{phrase('{count} selected', { count })}</div>
      {pick(actions, 'tidy').length > 0 ? (
        <div className="ao-panel-part">
          <div className="ao-sides" role="group" aria-label={phrase('Line up')}>
            {icons('left', 'centre', 'right', 'top', 'middle', 'bottom')}
          </div>
          <div className="ao-sides" role="group" aria-label={phrase('Spread')}>
            {icons('across', 'down')}
            {words('tidy')}
          </div>
          <LayOut actions={actions} />
        </div>
      ) : null}
      <div className="ao-panel-part">
        <div className="ao-sides" role="group" aria-label={phrase('Layers')}>
          {words('front', 'forward', 'backward', 'back')}
        </div>
        <div className="ao-sides">{words('group', 'ungroup', 'lock', 'hide')}</div>
        <div className="ao-sides">{words('wrap')}</div>
        <div className="ao-sides">{words('duplicate', 'delete')}</div>
      </div>
      <PlaceControls
        picked={props.movable}
        turns={frames.filter((one) => isTurnable(props.all, one))}
        frames={props.all}
        revision={revision}
        actions={actions}
        can={can}
        send={send}
      />
      {frame !== undefined && can('restyleFrames') ? (
        <StyleControls targets={[frame, ...others]} actor={actor} revision={revision} can={can} send={send} />
      ) : null}
      {edge !== undefined && can('styleConnectors') ? (
        <LineStyle edges={[edge, ...lines]} send={send} revision={revision} />
      ) : null}
    </>
  )
}
