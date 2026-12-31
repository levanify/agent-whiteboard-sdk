import {
  type BoardReader,
  board as boardType,
  type Frame,
  formulasOf,
  OpenArtifact,
  readOffice,
  shownFile,
} from '@agent-whiteboard/engine'
import { Effect } from 'effect'
import type { Answers, Job, Jobs, Kind } from '../data/looks.ts'
import { orRefuse, type Refused, refused } from '../data/refusals.ts'
import { newId } from '../rules/tokens.ts'
import { fileOf } from './file.ts'
import { findingsOf } from './findings.ts'
import { Fonts } from './fonts.ts'
import { pictureOf } from './picture.ts'
import { smallPicture } from './smaller-pictures.ts'

const byHand = 'Crop a copy in another program and put it in its place with replacePicture'
const cutOf = Effect.fnUntraced(function* (reader: BoardReader, id: string) {
  const frame = reader.frames.get(id as Frame['id']),
    picture = frame?.artwork
  if (frame === undefined) return yield* refused('not_there', `There is no frame ${id} on this board`)
  if (picture?.kind !== 'picture') return yield* refused('invalid', `${id} is not a picture`)
  if (picture.crop === undefined)
    return yield* refused('invalid', `Nothing of ${id} is hidden, because it is not cropped`)
  const bytes = yield* Effect.promise(() => shownFile(picture))
  return bytes === undefined
    ? yield* refused('unsupported', `This kind of picture cannot be cut here. ${byHand}`)
    : { bytes, alt: picture.alt }
})
/** What is in a Word, Excel or PowerPoint file, as frames. */
const officeOf = Effect.fnUntraced(function* ({ office, wish }: Jobs['office']) {
  const fonts = yield* (yield* Fonts).all,
    picture = (bytes: Uint8Array, most: number) => Effect.runPromise(smallPicture(bytes, most))
  return yield* orRefuse(
    yield* Effect.promise(() => readOffice(office, wish, { fonts, picture, next: () => newId('') })),
  )
})

export const done = Effect.fnUntraced(function* (job: Job): Effect.fn.Return<Answers[Kind], Refused, Fonts> {
  if (job.kind === 'office') return yield* officeOf(job)
  const { reader } = new OpenArtifact(boardType, job.board)
  yield* Effect.promise(() => formulasOf(reader.frames.values()))
  switch (job.kind) {
    case 'picture':
      return yield* pictureOf(reader, job)
    case 'check':
      return yield* findingsOf(reader, job)
    case 'cut':
      return yield* cutOf(reader, job.frame)
    case 'file':
      return yield* fileOf(reader, job)
  }
})
