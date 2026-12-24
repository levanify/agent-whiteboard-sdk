import type { ReactNode } from 'react'
import { IconPress, Press } from '../controls/press.tsx'
import { phrase } from '../language/phrase.ts'
import { type Action, pick } from './actions.ts'
import type { Size } from './sight.ts'

interface Input {
  readonly actions: readonly Action[]
  /** Of the canvas, so that the bar stands at the middle of its lower end. */
  readonly size: Size
  /** Opens the menu with all that can be done with the choice. */
  readonly menu: (at: { readonly x: number; readonly y: number }) => void
}
/** What a finger does most with the things it has chosen. With a mouse these are keys, or a press with one held. */
export function ChosenBar({ actions, size, menu }: Input): ReactNode {
  const [write] = pick(actions, 'write'),
    [more] = pick(actions, 'chooseMore')
  return (
    <div className="ao-chosen-place" style={{ width: size.width, height: size.height }}>
      <div className="ao-chosen-bar" role="toolbar" aria-label={phrase('The selection')}>
        {write === undefined || write.off === true ? null : <Press says={phrase('Write')} onPress={write.run} />}
        {pick(actions, 'crop').map(({ id, off, run }) =>
          off === true ? null : <Press key={id} says={phrase('Crop')} onPress={run} />,
        )}
        {pick(actions, 'duplicate', 'delete').map(({ id, icon, says, off, run }) =>
          icon === undefined ? null : <IconPress key={id} icon={icon} says={says} off={off === true} onPress={run} />,
        )}
        {more === undefined ? null : <Press says={more.says} on={more.on === true} onPress={more.run} />}
        <button
          type="button"
          className="ao-press"
          onClick={(event) => {
            const { left, top } = event.currentTarget.getBoundingClientRect()
            menu({ x: left, y: top })
          }}
        >
          {phrase('More')}
        </button>
      </div>
    </div>
  )
}
