import { type BoardReader, type FileHost, type Sample, byteLimit, pictureSize } from '@agent-whiteboard/engine'
import { useState, type ReactNode } from 'react'
import { ChooseFiles } from '../controls/choose-files.tsx'
import { Press } from '../controls/press.tsx'
import type { Controls, WorldFrame } from './frame-properties.tsx'

export interface Brush {
  readonly width: number
  readonly colour: string
}
interface Add extends Controls {
  readonly host: FileHost<BoardReader>
  readonly revision: number
  readonly center: { readonly x: number; readonly y: number }
  readonly issue: (message: string) => void
  readonly brush: Brush | undefined
  readonly ink: (value: Brush | undefined) => void
}
export function AddMedia({ host, revision, center, issue, brush, ink, can, send }: Add): ReactNode {
  const [sending, setSending] = useState(false)
  async function uploadImage(file: File) {
    const data = new Uint8Array(await file.arrayBuffer()),
      size = pictureSize(data)
    if (!size || size.across * size.down > 200000000) return undefined
    const upload = await host.sendFile({ name: file.name, size: file.size, bytes: async () => data })
    return { size, upload }
  }
  function add(file: File) {
    if (file.size > byteLimit) {
      issue('Choose an image up to two MiB.')
      return
    }
    setSending(true)
    const report = () => issue('The image could not be sent. Check your connection and try again.')
    uploadImage(file)
      .then((result) => {
        if (result === undefined) {
          issue('Choose a supported PNG, JPEG, GIF or BMP.')
          return
        }
        const { size, upload } = result
        const width = Math.min(240, (240 * size.across) / size.down)
        send(
          [
            {
              edit: 'insertPicture',
              label: file.name,
              upload,
              width,
              x: center.x - width / 2,
              y: center.y - (width * size.down) / size.across / 2,
            },
          ],
          'Insert picture',
          revision,
        )
      }, report)
      .finally(() => setSending(false))
  }
  return (
    <>
      {can('insertPicture') ? (
        <ChooseFiles
          says="Insert picture"
          shown={sending ? 'Sending picture' : 'Insert picture'}
          accept="image/png,image/jpeg,image/gif,image/bmp"
          off={sending}
          onFiles={([image]) => {
            if (image !== undefined) add(image)
          }}
        />
      ) : null}
      {can('drawStroke') ? (
        <Press
          says={brush === undefined ? 'Draw stroke' : 'Cancel stroke'}
          onPress={() => ink(brush === undefined ? { width: 4, colour: '#214263' } : undefined)}
        />
      ) : null}
      {brush !== undefined && can('drawStroke') ? (
        <>
          <label>
            Brush color
            <input
              type="color"
              value={brush.colour}
              onChange={(e) => ink({ ...brush, colour: e.currentTarget.value })}
            />
          </label>
          <label>
            Brush width
            <input
              type="range"
              min={1}
              max={100}
              value={brush.width}
              onChange={(e) => ink({ ...brush, width: Number(e.currentTarget.value) })}
            />
          </label>
        </>
      ) : null}
    </>
  )
}

interface Selected extends Controls {
  readonly item: WorldFrame
  readonly revision: number
}
export function SelectedMedia({ item, can, send, revision }: Selected): ReactNode {
  const [width, setWidth] = useState(String(item.width))
  const [index, setIndex] = useState(0)
  const art = item.artwork
  if (art?.kind === 'picture' && can('resizePicture'))
    return (
      <form
        className="ao-board-fields"
        onSubmit={(e) => {
          e.preventDefault()
          send([{ edit: 'resizePicture', id: item.id, width: Number(width) }], 'Resize picture', revision)
        }}
      >
        <label>
          Picture width
          <input
            type="number"
            className="ao-input"
            required
            min={0}
            step="any"
            value={width}
            onChange={(e) => setWidth(e.currentTarget.value)}
          />
        </label>
        <button type="submit" className="ao-press" disabled={!(Number(width) > 0)}>
          Resize picture
        </button>
      </form>
    )
  if (art?.kind !== 'ink' || !can('setInkPoint')) return null
  const point = art.samples[index]
  return (
    <div className="ao-board-fields">
      <label>
        Sample number
        <input
          type="number"
          min={1}
          max={art.samples.length}
          className="ao-input"
          value={index + 1}
          onChange={(e) => setIndex(Number(e.currentTarget.value) - 1)}
        />
      </label>
      {point === undefined ? null : (
        <SampleFields
          key={index}
          point={point}
          submit={(next) => send([{ edit: 'setInkPoint', id: item.id, index, ...next }], 'Update sample', revision)}
        />
      )}
    </div>
  )
}
function SampleFields({
  point,
  submit,
}: {
  readonly point: Sample
  readonly submit: (sample: Sample) => void
}): ReactNode {
  const [x, setX] = useState(String(point.x)),
    [y, setY] = useState(String(point.y)),
    [pressure, setPressure] = useState(String(point.pressure))
  return (
    <form
      className="ao-board-fields"
      onSubmit={(e) => {
        e.preventDefault()
        submit({ x: Number(x), y: Number(y), pressure: Number(pressure) })
      }}
    >
      <label>
        Sample X
        <input
          type="number"
          min={0}
          required
          step="any"
          className="ao-input"
          value={x}
          onChange={(e) => setX(e.currentTarget.value)}
        />
      </label>
      <label>
        Sample Y
        <input
          type="number"
          min={0}
          required
          step="any"
          className="ao-input"
          value={y}
          onChange={(e) => setY(e.currentTarget.value)}
        />
      </label>
      <label>
        Sample pressure
        <input
          type="number"
          min={0}
          max={1}
          step="any"
          required
          className="ao-input"
          value={pressure}
          onChange={(e) => setPressure(e.currentTarget.value)}
        />
      </label>
      <button type="submit" className="ao-press" disabled={!(Number(pressure) > 0)}>
        Update sample
      </button>
    </form>
  )
}
