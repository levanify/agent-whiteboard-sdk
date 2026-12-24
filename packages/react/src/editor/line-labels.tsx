import type { Connector } from '@agent-whiteboard/engine'
import { type ReactNode, useState } from 'react'
import { IconPress, Press } from '../controls/press.tsx'
import { phrase } from '../language/phrase.ts'
import type { Controls } from './frame-properties.tsx'
import { type LineWords, newWords, wordsEdit } from './line-words.ts'

interface Input extends Pick<Controls, 'send'> {
  readonly edge: Connector
  readonly revision: number
}
/** All labels of one line, to write, move and take away without a pointer. */
export function LineLabels({ edge, send, revision }: Input): ReactNode {
  const [adding, add] = useState<LineWords>()
  const others = (edge.moreLabels ?? []).toSorted((a, b) => a.at - b.at)
  const isWritten = (id: string) => others.some((one) => one.id === id)
  const write = (words: LineWords, label: string) => {
    const edit = wordsEdit(edge, words, label)
    if (edit !== undefined) send([edit], 'Write on a line', revision)
  }
  const place = (says: string, which: string | undefined, at: number) => (
    <PlaceField
      says={says}
      at={at}
      change={(labelAt) =>
        send(
          [{ edit: 'labelConnector', id: edge.id, ...(which === undefined ? {} : { which }), labelAt }],
          'Move a label',
          revision,
        )
      }
    />
  )
  return (
    <>
      <WordsField
        says={phrase('Label')}
        text={edge.label}
        done={(label) => write({ edge: edge.id, which: undefined }, label)}
      />
      {edge.label.trim() === '' ? null : (
        <div className="ao-row">{place(phrase('Place of the label'), undefined, edge.labelAt ?? 0.5)}</div>
      )}
      {others.map(({ id, text, at }, index) => (
        <div key={id} role="group" aria-label={phrase('Label {index}', { index: index + 2 })}>
          <WordsField
            says={phrase('Label {index}', { index: index + 2 })}
            text={text}
            done={(label) => write({ edge: edge.id, which: id }, label)}
          />
          <div className="ao-row">
            {place(phrase('Place of label {index}', { index: index + 2 }), id, at)}
            <IconPress
              icon="bin"
              says={phrase('Remove label {index}', { index: index + 2 })}
              onPress={() => write({ edge: edge.id, which: id }, '')}
            />
          </div>
        </div>
      ))}
      {adding?.which === undefined || isWritten(adding.which) ? null : (
        <WordsField
          says={phrase('New label')}
          text=""
          isNew
          done={(label) => {
            add(undefined)
            write(adding, label)
          }}
        />
      )}
      {edge.label.trim() === '' ? null : (
        <Press look="plain" says={phrase('Add a label')} onPress={() => add(newWords(edge))} />
      )}
    </>
  )
}

interface Words {
  readonly says: string
  readonly text: string
  readonly isNew?: boolean
  readonly done: (text: string) => void
}
function WordsField({ says, text, isNew, done }: Words): ReactNode {
  return (
    <label className="ao-field">
      {says}
      <textarea
        key={text}
        autoFocus={isNew === true}
        className="ao-input"
        rows={1}
        maxLength={32767}
        defaultValue={text}
        onBlur={(event) => done(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return
          event.preventDefault()
          event.currentTarget.blur()
        }}
      />
    </label>
  )
}

interface Place {
  readonly says: string
  readonly at: number
  readonly change: (at: number) => void
}
function PlaceField({ says, at, change }: Place): ReactNode {
  const [moving, move] = useState<number>()
  return (
    <input
      type="range"
      className="ao-line-place"
      title={phrase('Where along the line')}
      aria-label={says}
      min={0}
      max={100}
      step={5}
      value={moving ?? at * 100}
      onChange={(event) => move(Number(event.currentTarget.value))}
      // React tells of every place passed on the way. The browser's own event tells of the one that was chosen.
      ref={(field) => {
        const chosen = () => {
          if (field === null) return
          move(undefined)
          change(Number(field.value) / 100)
        }
        field?.addEventListener('change', chosen)
        return () => field?.removeEventListener('change', chosen)
      }}
    />
  )
}
