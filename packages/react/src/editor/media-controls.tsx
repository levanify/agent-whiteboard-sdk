import { type BoardReader, type FileHost, type Picture, type Sample, shownPart } from '@agent-whiteboard/engine'
import { type ReactNode, useState } from 'react'
import { ChooseFiles, FileField } from '../controls/choose-files.tsx'
import { askBeside } from '../controls/hooks/ask-beside.ts'
import { useWork } from '../controls/hooks/use-work.ts'
import { Icon } from '../controls/icon.tsx'
import { Press } from '../controls/press.tsx'
import { phrase } from '../language/phrase.ts'
import type { Aim } from './aiming.ts'
import { pictureKinds } from './any-picture.ts'
import type { Controls, WorldFrame } from './frame-properties.tsx'
import { SelectedLink } from './links.tsx'
import { type CropControls, HiddenPart, PictureCrop } from './picture-crop.tsx'
import { fieldsOf, newLook, type PictureFields } from './picture-look.ts'
import { inBatches, placing, sendPicture, sizeTogether, withoutHidden } from './picture-steps.ts'

type Host = FileHost<BoardReader>
type Issue = (message: string | undefined) => void
const notSent = (): string => phrase('The picture could not be sent. Check your connection and try again.')

/** Puts files on the board around a point, and says which of them could not be used. */
export async function addPictures(
  host: Host,
  files: readonly File[],
  center: { readonly x: number; readonly y: number },
  send: Controls['send'],
  issue: Issue,
  taken?: Parameters<typeof placing>[2],
  aim?: Aim,
): Promise<void> {
  const results = await Promise.all(files.map((file) => sendPicture(host, file))).catch(() => undefined)
  if (results === undefined) return issue(notSent())
  const pictures = results.filter((result) => typeof result !== 'string')
  if (pictures.length > 0) {
    const put = (at: typeof center, beside?: typeof taken): boolean => {
      const edits = placing(pictures, at, beside)
      let from = 0
      for (const count of inBatches(pictures)) {
        if (!send(edits.slice(from, from + count), count === 1 ? 'Insert picture' : `Insert ${count} pictures`))
          return false
        from += count
      }
      return true
    }
    if (aim === undefined) {
      if (!put(center, taken)) return
    } else {
      const size = sizeTogether(pictures)
      aim({
        name: pictures.length === 1 ? phrase('Picture') : phrase('{pictures} pictures', { pictures: pictures.length }),
        size,
        put: ({ x, y }) => put({ x: x + size.width / 2, y: y + size.height / 2 }),
        middle: () => put(center, taken),
      })
    }
  }
  const problems = results.filter((result) => typeof result === 'string')
  if (problems.length > 0) issue(problems.join(' '))
}

interface Add {
  readonly add: (files: readonly File[]) => Promise<void>
}
export function AddPictures({ add }: Add): ReactNode {
  const [sending, start] = useWork()
  return (
    <>
      <button type="button" className="ao-press" disabled={sending} onClick={(event) => askBeside(event.currentTarget)}>
        <Icon name="picture" />
        {sending ? phrase('Adding') : phrase('Picture')}
      </button>
      <FileField
        says={phrase('Insert pictures')}
        accept={pictureKinds}
        many
        off={sending}
        onFiles={(files) => start(() => add(files))}
      />
    </>
  )
}

interface Selected extends Controls {
  readonly host: Host
  readonly item: WorldFrame
  readonly revision: number
  readonly issue: Issue
  /** The crop that goes on, if one does. */
  readonly crop: CropControls | undefined
  readonly startCrop: (id: string) => void
}
export function SelectedMedia(props: Selected): ReactNode {
  const { item, can, send, revision } = props
  const [index, setIndex] = useState(0)
  const art = item.artwork
  if (art?.kind === 'link')
    return <SelectedLink item={item} address={art.address} can={can} send={send} revision={revision} />
  if (art?.kind === 'picture') return can('setPicture') ? <SelectedPicture {...props} picture={art} /> : null
  if (art?.kind !== 'ink' || !can('setInkPoint')) return null
  const point = art.samples[index]
  return (
    <div className="ao-board-fields">
      <label>
        {phrase('Sample number')}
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
function SelectedPicture({
  host,
  item,
  picture,
  send,
  revision,
  issue,
  crop,
  startCrop,
}: Selected & { readonly picture: Picture }): ReactNode {
  const { id } = item
  const [fields, setFields] = useState(() => fieldsOf(picture)),
    write = (change: Partial<PictureFields>) => setFields((now) => ({ ...now, ...change }))
  if (crop?.now.id === id) return <PictureCrop {...crop} />
  const look = newLook(picture, fields)
  async function replace(file: File) {
    const sent = await sendPicture(host, file).catch(notSent)
    if (typeof sent === 'string') issue(sent)
    else send([{ edit: 'replacePicture', id, upload: sent.upload }], 'Replace picture')
  }
  async function removeHidden() {
    // Large photos take a second, so the button shows first that it is working.
    await new Promise((resolve) => setTimeout(resolve, 50))
    const step = await withoutHidden(host, id, picture).catch(notSent)
    if (step === undefined)
      issue(
        phrase('This kind of picture cannot be cut here. Crop a copy in another program, and choose it with Replace.'),
      )
    else if (typeof step === 'string') issue(step)
    else send([step], 'Remove the hidden part of a picture', revision)
  }
  const part = shownPart(picture)
  return (
    <form
      className="ao-panel-part"
      aria-label={phrase('Picture')}
      onSubmit={(event) => {
        event.preventDefault()
        if (look !== undefined) send([{ edit: 'setPicture', id, ...look }], 'Change picture', revision)
      }}
    >
      <div className="ao-sides">
        <Press says={phrase('Crop')} look="plain" onPress={() => startCrop(id)} />
        <ChooseFiles
          says={phrase('Replace picture')}
          shown={phrase('Replace')}
          accept={pictureKinds}
          onFiles={([file]) => {
            if (file !== undefined) void replace(file)
          }}
        />
        <span className="ao-quiet">
          {part.width} × {part.height}
        </span>
      </div>
      {picture.crop === undefined ? null : <HiddenPart picture={picture} remove={removeHidden} />}
      <label className="ao-field">
        {phrase('What it shows')}
        <textarea
          className="ao-input"
          rows={2}
          maxLength={2000}
          placeholder={phrase('For people who cannot see it')}
          value={fields.says}
          onChange={(event) => write({ says: event.currentTarget.value })}
        />
      </label>
      <div className="ao-pair">
        <label className="ao-field">
          {phrase('Round corners')}
          <input
            type="number"
            className="ao-input"
            min={0}
            max={100_000}
            step="any"
            value={fields.radius}
            onChange={(event) => write({ radius: event.currentTarget.value })}
          />
        </label>
        <label className="ao-field">
          {phrase('Border')}
          <input
            type="number"
            className="ao-input"
            min={0}
            max={1000}
            step="any"
            value={fields.thick}
            onChange={(event) => write({ thick: event.currentTarget.value })}
          />
        </label>
        <label className="ao-field">
          {phrase('Border colour')}
          <input
            type="color"
            className="ao-input"
            value={fields.colour}
            onChange={(event) => write({ colour: event.currentTarget.value })}
          />
        </label>
      </div>
      <button type="submit" className="ao-press" data-look="main" disabled={look === undefined}>
        {phrase('Apply')}
      </button>
    </form>
  )
}
function SampleFields({
  point,
  submit,
}: {
  readonly point: Sample
  readonly submit: (sample: Sample) => void
}): ReactNode {
  const [{ x, y, pressure }, setFields] = useState({
      ...{ x: String(point.x), y: String(point.y), pressure: String(point.pressure) },
    }),
    write = (change: Partial<Record<keyof Sample, string>>) => setFields((now) => ({ ...now, ...change }))
  return (
    <form
      className="ao-board-fields"
      onSubmit={(e) => {
        e.preventDefault()
        submit({ x: Number(x), y: Number(y), pressure: Number(pressure) })
      }}
    >
      <label>
        {phrase('Sample X')}
        <input
          type="number"
          min={0}
          required
          step="any"
          className="ao-input"
          value={x}
          onChange={(e) => write({ x: e.currentTarget.value })}
        />
      </label>
      <label>
        {phrase('Sample Y')}
        <input
          type="number"
          min={0}
          required
          step="any"
          className="ao-input"
          value={y}
          onChange={(e) => write({ y: e.currentTarget.value })}
        />
      </label>
      <label>
        {phrase('Sample pressure')}
        <input
          type="number"
          min={0}
          max={1}
          step="any"
          required
          className="ao-input"
          value={pressure}
          onChange={(e) => write({ pressure: e.currentTarget.value })}
        />
      </label>
      <button type="submit" className="ao-press" disabled={!(Number(pressure) > 0)}>
        {phrase('Update sample')}
      </button>
    </form>
  )
}
