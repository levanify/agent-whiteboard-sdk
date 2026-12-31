import {
  type BoardReader,
  type FileHost,
  type FrameGroup,
  frameGroup,
  freshIds,
  groupOf,
  holdsCells,
  type Imported,
  ifReads,
  inserting as inserted,
  isRefusal,
  linkSize,
  type Refusal,
  readExcalidraw,
  readTable,
  scene,
  webAddress,
} from '@agent-whiteboard/engine'
import { phrase } from '../language/phrase.ts'
import { reasonOf } from '../language/refusals.ts'
import { addedTo, allIn, around, type Box, type Chosen, nothing, type Picked, type Point } from './chosen.ts'
import { type Copied, type Pasted, packed, readClipboard, unpacked, writeClipboard } from './clipboard.ts'
import { besideOriginals } from './dropping.ts'
import type { Command, Controls } from './frame-properties.tsx'
import { addPictures } from './media-controls.tsx'
import { adding } from './steps.ts'
import type { chosenCells, Range } from './table-range.ts'

interface Input extends Pick<Controls, 'send'> {
  readonly host: FileHost<BoardReader>
  readonly choose: (chosen: Chosen) => void
  readonly issue: (message: string | undefined) => void
  /** Moves the board so that a box is in the middle. */
  readonly look?: (box: Box) => void
  /** Told which note was made from a text. */
  readonly wrote?: (id: string) => void
  /** Gets the files that are not pictures. */
  readonly onFiles?: ((files: readonly File[], at: Point) => void) | undefined
}
type Cells = NonNullable<ReturnType<typeof chosenCells>>
const newId = (): string => crypto.randomUUID().replaceAll('-', '')

const isEmpty = ({ frames, connectors }: FrameGroup): boolean => frames.length + connectors.length === 0
/** Where a group stands: around its outermost frames and the loose ends of its lines. */
const placeOf = ({ frames, connectors }: FrameGroup) =>
  around([
    ...frames.filter((frame) => frame.parent === null),
    ...connectors.flatMap(({ from, to }) =>
      [from, to].flatMap((end) => ('id' in end ? [] : [{ ...end, width: 0, height: 0 }])),
    ),
  ])

/** What copy, paste, duplicate and drop do to the board. */
export function pasting({ host, send, choose, issue, look, wrote, onFiles }: Input) {
  /** Makes changes and chooses what they added. */
  const inserting = () => {
    let added = nothing
    return (edits: readonly Command[], says: string): boolean => {
      const before = allIn(host.view().reader)
      if (!send(edits, says)) return false
      added = added.union(addedTo(host.view().reader, before))
      choose(added)
      return true
    }
  }
  const insert = (edits: readonly Command[], says: string) => inserting()(edits, says)
  const fresh = (group: FrameGroup): FrameGroup | undefined => {
    const copy = freshIds(group, newId, host.view().reader)
    if (!isRefusal(copy)) return copy
    issue(reasonOf(copy))
    return undefined
  }
  /** The top left of what is pasted around a point. Pasted twice at one place, the second one would hide the first. */
  const cornerAt = (box: Pick<Box, 'width' | 'height'>, at: Point): Point => {
    const { frames, edges } = host.view().reader
    const taken = [...frames.values()].filter((frame) => frame.parent === null),
      lines = [...edges.values()].flatMap((edge) => placeOf({ frames: [], connectors: [edge] }) ?? [])
    let x = Math.round(at.x - box.width / 2),
      y = Math.round(at.y - box.height / 2)
    while ([...taken, ...lines].some((other) => other.x === x && other.y === y)) {
      x += 20
      y += 20
    }
    return { x, y }
  }
  const pasteGroup = (group: FrameGroup, at: Point) => {
    const copy = fresh(group),
      box = placeOf(group)
    if (copy === undefined || box === undefined) return
    insert([{ edit: 'insertFrames', ...copy, ...cornerAt(box, at) }], 'Paste')
  }
  const pasteRead = (read: Imported | Refusal, at: Point) => {
    if (isRefusal(read)) return issue(read.message)
    const box = placeOf(read)
    if (box === undefined) return
    const { x, y } = cornerAt(box, at)
    if (insert(inserted(read, x, y), 'Paste') && read.leftOut.length > 0) issue(read.leftOut.join('. '))
  }
  /** Where they were dropped, or in free room beside what is `taken`. */
  const addFiles = async (
    files: readonly File[],
    at: Point,
    taken?: Parameters<typeof addPictures>[5],
    aim?: Parameters<typeof addPictures>[6],
  ): Promise<void> => {
    const isForUs = ({ type }: File): boolean => onFiles === undefined || type.startsWith('image/'),
      others = files.filter((file) => !isForUs(file))
    if (others.length > 0) onFiles?.(others, at)
    if (others.length === files.length) return
    const insert = inserting()
    const send = (edits: readonly Command[], says: string): boolean => {
      const before = allIn(host.view().reader)
      if (!insert(edits, says)) return false
      const { reader } = host.view(),
        added = addedTo(reader, before),
        box = taken && around(scene(reader).filter(({ id }) => added.has(id)))
      if (box !== undefined) look?.(box)
      return true
    }
    await addPictures(host, files.filter(isForUs), at, send, issue, taken, aim)
  }
  const paste = async ({ html, text, files }: Pasted, at: Point): Promise<void> => {
    const content = unpacked(html)
    if (content !== undefined) {
      const group = ifReads(frameGroup, content)
      if (group === undefined || isEmpty(group)) issue(phrase('This was copied from a board that this one cannot read'))
      else pasteGroup(group, at)
    } // A spreadsheet copies its cells as a picture too, and a file is copied with its name. The words win over the first only.
    else if (files.length > 0 && (html === '' || text === '')) await addFiles(files, at)
    else if (/^\{\s*"type":\s*"excalidraw\/clipboard"/.test(text)) pasteRead(readExcalidraw(text, newId), at)
    else if (holdsCells(text)) pasteRead(readTable(text, '', newId), at)
    else if (/^https?:\/\/\S+$/i.test(text.trim()) && webAddress(text) !== undefined) {
      const address = text.trim()
      insert([{ edit: 'insertLink', address, title: '', ...cornerAt(linkSize(address), at) }], 'Paste')
    } else if (text.trim() !== '') {
      const { id, edits } = adding('note', at, [], host.view().reader.theme)
      const label = text.trim().slice(0, 32_767)
      const isIn = insert(
        edits.map((edit) => (edit.edit === 'addFrame' ? { ...edit, label } : edit)),
        'Paste',
      )
      if (isIn) wrote?.(id)
    }
  }
  const groupFrom = ({ roots, lines }: Picked) =>
    groupOf(
      host.view().reader,
      [...roots, ...lines].map((item) => item.id),
    )
  const copy = (picked: Picked): Copied | undefined => {
    const group = groupFrom(picked)
    return group === undefined || isEmpty(group) ? undefined : packed(group)
  }
  return {
    copy,
    paste,
    /** Makes changes and chooses what they added. */
    insert,
    addFiles,
    /** For a menu, which has to ask the browser for the clipboard. */
    copyFromMenu: async (picked: Picked): Promise<boolean> => {
      const copied = copy(picked)
      if (copied === undefined) return false
      try {
        await writeClipboard(copied)
        return true
      } catch {
        issue(phrase('The browser did not let this page use the clipboard. Use the keyboard to copy'))
        return false
      }
    },
    /** The same for the chosen cells of a table. */
    cellsFromMenu: async (
      what: 'cut' | 'copy' | 'paste',
      cells: Cells,
      choose: (range: Range) => void,
    ): Promise<void> => {
      try {
        if (what !== 'paste') {
          await writeClipboard(cells.copied(what === 'cut'))
          const edits = what === 'cut' ? cells.cleared() : []
          if (edits.length > 0) send(edits, 'Cut cells')
          return
        }
        const { edits, range } = cells.pasted(await readClipboard())
        if (edits.length > 0 && send(edits, 'Paste') && range !== undefined) choose(range)
      } catch {
        issue(phrase('The browser did not let this page use the clipboard. Use the keyboard'))
      }
    },
    pasteFromMenu: async (at: Point): Promise<void> => {
      let pasted: Pasted
      try {
        pasted = await readClipboard()
      } catch {
        issue(phrase('The browser did not let this page read the clipboard. Use the keyboard to paste'))
        return
      }
      await paste(pasted, at)
    },
    /** A copy stays inside the frame that the original is in, unless `join` puts it somewhere else. */
    duplicate: (
      picked: Picked,
      by: Point,
      join = (copies: ReadonlyMap<string, string>) => besideOriginals(scene(host.view().reader), picked.roots, copies),
    ): void => {
      const group = groupFrom(picked),
        copy = group === undefined ? undefined : fresh(group),
        box = group === undefined ? undefined : placeOf(group)
      if (group === undefined || copy === undefined || box === undefined) return
      const copies = new Map<string, string>()
      for (const [i, { id }] of group.frames.entries()) copies.set(id, copy.frames[i]?.id ?? id)
      insert([{ edit: 'insertFrames', ...copy, x: box.x + by.x, y: box.y + by.y }, ...join(copies)], 'Duplicate')
    },
  }
}
/** The same from one press to the next. */
export function usePasting(input: Input): ReturnType<typeof pasting> {
  'use memo'
  return pasting(input)
}
