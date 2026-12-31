import { Result, Schema } from 'effect'
import { readAs } from '../kernel/define/read-as.ts'
import { isRefusal, type Refusal, refuse } from '../kernel/define/refusal.ts'
import { Board, type BoardReader, type Frame } from '../model/frame.ts'
import { bytesOfText, textOfBytes } from '../xml/encoding.ts'
import { boardIn, saveBoard } from './snapshot.ts'

/** The largest file that a board can be saved in and opened from. */
export const boardFileLimit = 32 * 1024 * 1024
export const boardFileEnd = '.whiteboard'
const format = 'agent-whiteboard',
  newest = 1
const envelope = Schema.Struct({
  format: Schema.Literal(format),
  version: Schema.Int.check(Schema.isGreaterThan(0)),
  board: Schema.Unknown,
})

const withoutPeople = ({ noteOwner: _owner, reactions: _reactions, ...frame }: Frame): Frame => frame
/** What is on a board, without the people: no comments, no reactions, no owners of notes and no history. */
export function saveBoardFile(state: BoardReader, title: string): Uint8Array | Refusal {
  const alone = new Board(title, [...state.frames.values()].map(withoutPeople))
  alone.dress(state.theme)
  alone.paint(state.background)
  for (const edge of state.edges.values()) alone.connect(edge)
  const bytes = bytesOfText(
    `{"format":${JSON.stringify(format)},"version":${newest},"board":${textOfBytes(saveBoard(alone))}}\n`,
  )
  return bytes.length > boardFileLimit
    ? refuse(
        'too_large',
        'This board is larger than a board file can be (32 MB). Export some of its frames, or take large pictures off it',
      )
    : bytes
}

export interface BoardFile {
  readonly title: string
  readonly frameCount: number
  readonly bytes: Uint8Array
}
/** The board in a file that anybody may have written. Its IDs are those of the file, so copy it before you keep it. */
export function readBoardFile(text: string): BoardFile | Refusal {
  if (text.length > boardFileLimit) return refuse('too_large', 'Choose a board file of at most 32 MB')
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch (error) {
    if (error instanceof SyntaxError) return refuse('invalid', 'This is not a board file')
    throw error
  }
  const file = readAs(envelope, value)
  if (Result.isFailure(file)) return refuse('invalid', 'This is not a board file')
  if (file.success.version > newest)
    return refuse('unsupported', 'A newer version of Agent Whiteboard made this file. Update this one first')
  const board = boardIn(file.success.board)
  if (isRefusal(board)) return refuse('invalid', 'This board file is damaged or was changed by hand')
  const alone = new Board(board.title, [...board.frames.values()].map(withoutPeople))
  alone.dress(board.theme)
  alone.paint(board.background)
  for (const edge of board.edges.values()) alone.connect(edge)
  return {
    title: board.title.trim().slice(0, 200) || 'Board',
    frameCount: alone.frames.size,
    bytes: saveBoard(alone),
  }
}
