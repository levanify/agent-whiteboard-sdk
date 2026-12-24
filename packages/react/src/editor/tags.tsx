import { tagsOf } from '@agent-whiteboard/engine'
import { type ReactNode, useId, useState } from 'react'
import { Icon } from '../controls/icon.tsx'
import { phrase } from '../language/phrase.ts'
import type { Controls, WorldFrame } from './frame-properties.tsx'
import { whenChanged } from './style-controls.tsx'

interface Input extends Controls {
  /** The chosen frames that are not locked. */
  readonly targets: readonly WorldFrame[]
  readonly frames: readonly WorldFrame[]
}
export function TagControls({ targets, frames, can, send }: Input): ReactNode {
  const [name, setName] = useState('')
  const known = useId(),
    all = tagsOf({ frames }),
    ids = targets.map(({ id }) => id)
  if (!can('tagFrames') || targets.length === 0) return null
  const here = tagsOf({ frames: targets })
  return (
    <form
      className="ao-panel-part"
      aria-label={phrase('Tags')}
      onSubmit={(event) => {
        event.preventDefault()
        if (name.trim() !== '' && send([{ edit: 'tagFrames', ids, add: [{ name }] }], 'Add a tag')) setName('')
      }}
    >
      {here.length === 0 ? null : (
        <div className="ao-tags">
          {here.map((tag) => (
            <span key={tag.name} className="ao-tag">
              <input
                key={tag.colour}
                type="color"
                className="ao-colour"
                title={phrase('Colour of this tag on the whole board')}
                aria-label={phrase('Colour of {name}', { name: tag.name })}
                defaultValue={tag.colour}
                ref={whenChanged((colour) => {
                  const everywhere = all.find((one) => one.name === tag.name)?.ids ?? tag.ids
                  send(
                    [{ edit: 'tagFrames', ids: [...everywhere], add: [{ name: tag.name, colour }] }],
                    'Change the colour of a tag',
                  )
                })}
              />
              <span>{targets.length > 1 ? `${tag.name} (${tag.ids.length})` : tag.name}</span>
              <button
                type="button"
                title={phrase('Remove {name}', { name: tag.name })}
                aria-label={phrase('Remove the tag {name}', { name: tag.name })}
                onClick={() => send([{ edit: 'tagFrames', ids: [...tag.ids], remove: [tag.name] }], 'Remove a tag')}
              >
                <Icon name="close" />
              </button>
            </span>
          ))}
        </div>
      )}
      <div className="ao-look-row">
        <input
          className="ao-input"
          aria-label={phrase('New tag')}
          placeholder={phrase('Add a tag')}
          maxLength={40}
          list={known}
          value={name}
          onChange={(event) => setName(event.currentTarget.value)}
        />
        <datalist id={known}>
          {all.map((tag) => (
            <option key={tag.name} value={tag.name} />
          ))}
        </datalist>
        <button type="submit" className="ao-press" disabled={name.trim() === ''}>
          {phrase('Add')}
        </button>
      </div>
    </form>
  )
}

interface List {
  readonly frames: readonly WorldFrame[]
  readonly choose: (ids: readonly string[]) => void
}
/** All tags of the board with how many frames have them. One press chooses these frames. */
export function TagList({ frames, choose }: List): ReactNode {
  const tags = tagsOf({ frames })
  if (tags.length === 0) return null
  return (
    <section className="ao-panel-part" aria-label={phrase('Tags on this board')}>
      <span className="ao-panel-title">{phrase('Tags')}</span>
      <div className="ao-tags">
        {tags.map(({ name, colour, ids }) => (
          <button
            key={name}
            type="button"
            className="ao-tag"
            title={phrase('Select all with {name}', { name })}
            onClick={() => choose(ids)}
          >
            <span className="ao-colour" style={{ background: colour }} />
            <span>{name}</span>
            <span className="ao-quiet">{ids.length}</span>
          </button>
        ))}
      </div>
    </section>
  )
}
