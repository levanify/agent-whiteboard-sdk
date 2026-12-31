import {
  besideAll,
  byteLimit,
  type Imported,
  ifReads,
  inserting,
  isRefusal,
  loosely,
  mustBe,
  named,
  type RawEdit,
  type Refusal,
  readAs,
} from '@agent-whiteboard/engine'
import { boardPicture, type LiveBoard, phrase, reasonOf } from '@agent-whiteboard/react'
import { Result, Schema } from 'effect'
import { made, ServerError, whyNot } from './server.ts'

export interface Wish {
  readonly format: 'svg' | 'pdf' | 'pptx' | 'csv' | 'texts' | 'board'
  readonly ids?: readonly string[] | undefined
  readonly pages?: 'one' | 'frames' | undefined
  /** Without the background of the board. */
  readonly clear?: boolean | undefined
}
export interface Taken {
  readonly file: Blob
  readonly name: string
  readonly leftOut: readonly string[]
}

const lines = Schema.Array(Schema.String)
async function send(path: string, body: string): Promise<Response> {
  const response = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body }).catch(
    () => {
      throw new ServerError(0, phrase('There is no connection to the server'))
    },
  )
  if (response.ok) return response
  const answer: unknown = await response.json().catch(() => undefined)
  throw new ServerError(response.status, whyNot(answer))
}

/** The server draws the board, so that everybody gets the same file. */
export async function takeFile(board: string, wish: Wish): Promise<Taken> {
  const response = await send(`/api/boards/${board}/file`, JSON.stringify(wish)),
    name = /filename\*=UTF-8''(.*)$/.exec(response.headers.get('Content-Disposition') ?? '')?.[1] ?? phrase('Board'),
    leftOut = decodeURIComponent(response.headers.get('X-Left-Out') ?? '[]')
  return { file: await response.blob(), name: decodeURIComponent(name), leftOut: mustBe(lines, JSON.parse(leftOut)) }
}
/** A page may show it like this. Another address is not allowed here. */
export const addressOf = (svg: string): string => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
/** Browsers make no picture that is much larger than this. */
const longestSide = 8_000
/** A JPEG has no see-through dots, so it is on white where the board has no colour of its own. */
export async function takePicture(
  board: string,
  ids: Wish['ids'],
  kind: 'png' | 'jpeg',
  scale: number,
  wantsClear: boolean,
): Promise<Taken> {
  const isClear = wantsClear && kind === 'png',
    drawn = await takeFile(board, { format: 'svg', ids, clear: isClear }),
    picture = new Image()
  picture.src = addressOf(await drawn.file.text())
  await picture.decode()
  const { naturalWidth: across, naturalHeight: down } = picture,
    fits = Math.min(scale, longestSide / Math.max(across, down))
  const canvas = new OffscreenCanvas(Math.max(1, across * fits), Math.max(1, down * fits)),
    context = canvas.getContext('2d')
  if (context === null) throw new Error(phrase('This browser cannot make a picture'))
  if (!isClear) {
    context.fillStyle = '#ffffff'
    context.fillRect(0, 0, canvas.width, canvas.height)
  }
  context.drawImage(picture, 0, 0, canvas.width, canvas.height)
  const smaller =
    fits < scale
      ? [
          phrase('The picture is {width} by {height} dots, because a larger one is not possible', {
            width: canvas.width,
            height: canvas.height,
          }),
        ]
      : []
  return {
    file: await canvas.convertToBlob(kind === 'png' ? { type: 'image/png' } : { type: 'image/jpeg', quality: 0.92 }),
    name: drawn.name.replace(/\.svg$/, kind === 'png' ? '.png' : '.jpg'),
    leftOut: [...drawn.leftOut, ...smaller],
  }
}
export function save({ file, name }: Taken): void {
  const link = document.createElement('a'),
    address = URL.createObjectURL(file)
  link.href = address
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(address), 10_000)
}

/** `where` is an organization, or the board that it is opened from. */
export async function openBoardFile(
  file: Blob,
  where: { readonly organization?: string; readonly beside?: string },
): Promise<string> {
  const path = `/api/board-files?${new URLSearchParams({ ...where })}`
  return mustBe(made, await (await send(path, await file.text())).json()).id
}

export const newId = (): string => crypto.randomUUID().replaceAll('-', '')
function edit(board: LiveBoard, edits: readonly RawEdit[], says: string): void {
  const failed = board.edit(edits, says)
  if (failed !== undefined) throw new Error(reasonOf(failed.refusal))
}
/** Puts what was read at a point, or to the right of everything, and shows it. Undo takes all of it away. */
export function putBeside(
  board: LiveBoard,
  read: Imported | Refusal,
  says: string,
  at = besideAll(board.view().reader),
): readonly string[] {
  if (isRefusal(read)) throw new Error(reasonOf(read))
  const { x, y } = at
  edit(board, inserting(read, x, y), says)
  const first = read.frames[0]
  if (first !== undefined) board.goTo(first.id)
  return read.leftOut
}
export async function putPicture(board: LiveBoard, file: File, at = besideAll(board.view().reader)): Promise<void> {
  const picture = await boardPicture(file)
  if (picture === undefined) throw new Error(phrase('This browser cannot show this file as a picture'))
  const { x, y } = at,
    upload = await board.sendFile({ bytes: async () => picture.bytes }),
    width = Math.min(480, picture.across)
  edit(board, [{ edit: 'insertPicture', upload, x, y, width, label: file.name }], phrase('Insert picture'))
  const added = [...board.view().reader.frames.keys()].at(-1)
  if (added !== undefined) board.goTo(added)
}

const mostTogether = 8 * 1024 * 1024
const drawing = loosely({ files: named(Schema.String, Schema.Unknown) })
const held = loosely({ dataURL: Schema.String })
/** Turns the pictures in a drawing into ones that a board can hold, and that fit into one change together. */
export async function withBoardPictures(source: string): Promise<string> {
  const read = readAs(drawing, parsed(source))
  if (Result.isFailure(read)) return source
  const pictures = Object.entries(read.success.files).flatMap(([id, one]) => {
    const file = ifReads(held, one),
      [, type, data] = /^data:([\w/+.-]+);base64,([\s\S]*)$/.exec(file?.dataURL ?? '') ?? []
    if (type === undefined || data === undefined) return []
    try {
      return [{ id, file: new Blob([Uint8Array.from(atob(data), (letter) => letter.charCodeAt(0))], { type }) }]
    } catch {
      return []
    }
  })
  const all = pictures.reduce((sum, { file }) => sum + file.size, 0),
    each = all > mostTogether ? Math.min(byteLimit, mostTogether / pictures.length) : byteLimit
  const files: Record<string, unknown> = { ...read.success.files }
  for (const { id, file } of pictures) {
    const picture = await boardPicture(file, each)
    if (picture === undefined) continue
    let letters = ''
    for (const byte of picture.bytes) letters += String.fromCharCode(byte)
    // The reader looks at the bytes and not at this name.
    files[id] = { dataURL: `data:image/png;base64,${btoa(letters)}` }
  }
  return JSON.stringify({ ...read.success, files })
}
function parsed(source: string): unknown {
  try {
    return JSON.parse(source)
  } catch {
    return undefined
  }
}
const marked = Schema.Struct({ format: Schema.Literal('agent-whiteboard') })
export const isBoardFile = (source: string): boolean => Result.isSuccess(readAs(marked, parsed(source)))
