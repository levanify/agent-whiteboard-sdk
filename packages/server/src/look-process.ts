import {
  type BoardReader,
  board as boardType,
  boxOf,
  branchBox,
  type Connector,
  checkBoard,
  type Frame,
  formulasOf,
  framesOf,
  isRefusal,
  labelRoom,
  labelsOf,
  lackingSays,
  mapNodes,
  OpenArtifact,
  outlined,
  type Refusal,
  reachOf,
  readOffice,
  refuse,
  routeEach,
  scene,
  shownFile,
  vector,
} from '@agent-whiteboard/engine'
import { createCanvas, loadImage } from '@napi-rs/canvas'
import { fileOf } from './exports.ts'
import type { Answer, Area, Job } from './looks.ts'
import { allFonts } from './picture.ts'
import { newId } from './rules/tokens.ts'
import { smallPicture, withSmallerPictures } from './smaller-pictures.ts'

/** Models look at pictures of up to about this many bytes. */
const mostBytes = 3_500_000
const margin = 24
const findingsAtOnce = 100
const byHand = 'Crop a copy in another program and put it in its place with replacePicture'

type Side = 'left' | 'right' | 'top' | 'bottom'
type Edges = Readonly<Record<Side, number>>
/** Where each connector is drawn. A label can be wider than its line. */
function reaches(reader: BoardReader, placed: ReturnType<typeof scene>): ReadonlyMap<Connector['id'], Edges> {
  return new Map(
    routeEach(reader.edges.values(), placed).flatMap(({ edge, path }) => {
      if (isRefusal(path)) return []
      const drawn = [reachOf(path), ...labelsOf(path).map((label) => labelRoom(label, path.look))]
      const box = {
        left: Math.min(...drawn.map(({ x }) => x)),
        right: Math.max(...drawn.map(({ x, width }) => x + width)),
        top: Math.min(...drawn.map(({ y }) => y)),
        bottom: Math.max(...drawn.map(({ y, height }) => y + height)),
      }
      return [[edge.id, box]]
    }),
  )
}
/** What the asked frames take up, or the whole board, with a little room around it. */
function areaOf(reader: BoardReader, ids: readonly string[] | undefined): Area | Refusal {
  const placed = scene(reader),
    asked = ids === undefined ? undefined : new Set(ids)
  const missing = ids?.find((id) => !reader.frames.has(id as Frame['id']))
  if (missing !== undefined) return refuse('not_there', `There is no frame ${missing} on this board`)
  const framed = placed.flatMap((frame): Edges[] => {
    if (asked?.has(frame.id) === false || frame.paint === null) return []
    const nodes = frame.branches === undefined ? [] : mapNodes(frame)
    return [frame.paint, ...nodes.map(branchBox)]
  })
  const boxes = asked === undefined ? [...framed, ...reaches(reader, placed).values()] : framed
  if (boxes.length === 0)
    return asked === undefined
      ? { x: 0, y: 0, width: 400, height: 300 }
      : refuse('invalid', 'None of these frames can be seen. Their parents hide them')
  const x = boxes.reduce((least, box) => Math.min(least, box.left), Infinity) - margin,
    y = boxes.reduce((least, box) => Math.min(least, box.top), Infinity) - margin
  return {
    x,
    y,
    width: boxes.reduce((most, box) => Math.max(most, box.right), -Infinity) + margin - x,
    height: boxes.reduce((most, box) => Math.max(most, box.bottom), -Infinity) + margin - y,
  }
}
/** The board with only the connectors that come near this part, because each one takes time to draw. */
function near(reader: BoardReader, { x, y, width, height }: Area): BoardReader {
  const seen = reaches(reader, scene(reader))
  const edges = [...reader.edges].filter(([id]) => {
    const box = seen.get(id)
    return box !== undefined && box.right >= x && box.left <= x + width && box.bottom >= y && box.top <= y + height
  })
  const { template, title, frames, children, margin: comments, anchorFor, addressOf, background } = reader
  return {
    background,
    template,
    title,
    frames,
    children,
    margin: comments,
    anchorFor,
    addressOf,
    edges: new Map(edges),
  }
}

/** What only this picture lacks must not look like something that is wrong on the board. */
function lacking(missing: readonly string[], empty: number): { readonly warning?: string } {
  const says = [
    ...(missing.length === 0 ? [] : [lackingSays(missing)]),
    ...(empty === 0
      ? []
      : [`${empty} ${empty === 1 ? 'picture is' : 'pictures are'} too large to draw here and left empty`]),
  ]
  return says.length === 0 ? {} : { warning: `${says.join('. ')}. The board itself is right, and people see it whole` }
}

async function picture(reader: BoardReader, { region, ids, size }: Extract<Job, { kind: 'picture' }>) {
  const area = region ?? areaOf(reader, ids)
  if (isRefusal(area)) return area
  // A small part is not blown up to more than twice its size.
  let scale = Math.min(2, size / Math.max(area.width, area.height))
  const { x, y, width, height } = area
  const small = await withSmallerPictures(
    near(reader, area),
    (paint) => paint.right > x && paint.left < x + width && paint.bottom > y && paint.top < y + height,
    scale,
  )
  const drawn = vector(small.reader, area, await allFonts())
  if (isRefusal(drawn)) return drawn
  for (;;) {
    const width = Math.max(1, Math.round(area.width * scale)),
      height = Math.max(1, Math.round(area.height * scale))
    const { svg, missing } = await outlined(drawn.bytes, await allFonts(), { width, height }),
      image = await loadImage(Buffer.from(svg))
    const canvas = createCanvas(width, height),
      pen = canvas.getContext('2d')
    pen.fillStyle = '#ffffff'
    pen.fillRect(0, 0, width, height)
    pen.drawImage(image, 0, 0, width, height)
    const png = await canvas.encode('png')
    if (png.length <= mostBytes || Math.max(width, height) < 400)
      return {
        png: new Uint8Array(png),
        about: { region: area, width, height, scale, ...lacking(missing, small.empty) },
      }
    scale *= 0.7
  }
}

async function faults(reader: BoardReader, { region, ids }: Extract<Job, { kind: 'check' }>) {
  const missing = ids?.find((id) => !reader.frames.has(id as Frame['id']))
  if (missing !== undefined) return refuse('not_there', `There is no frame ${missing} on this board`)
  const all = checkBoard(reader, await allFonts())
  const asked =
    region === undefined && ids === undefined
      ? undefined
      : new Set<string>([
          ...(ids ?? []),
          ...scene(reader).flatMap((frame) => {
            const box = boxOf(frame)
            return region !== undefined &&
              box.left < region.x + region.width &&
              box.right > region.x &&
              box.top < region.y + region.height &&
              box.bottom > region.y
              ? [frame.id]
              : []
          }),
        ])
  // Two arrows that lie on each other are a matter of the frames at their ends.
  if (asked !== undefined)
    for (const edge of reader.edges.values()) if (framesOf(edge).some((id) => asked.has(id))) asked.add(edge.id)
  const found = asked === undefined ? all : all.filter((one) => one.ids.some((id) => asked.has(id)))
  return { findings: found.slice(0, findingsAtOnce), count: found.length }
}

async function cut(reader: BoardReader, id: string) {
  const frame = reader.frames.get(id as Frame['id']),
    picture = frame?.artwork
  if (frame === undefined) return refuse('not_there', `There is no frame ${id} on this board`)
  if (picture?.kind !== 'picture') return refuse('invalid', `${id} is not a picture`)
  if (picture.crop === undefined) return refuse('invalid', `Nothing of ${id} is hidden, because it is not cropped`)
  const bytes = await shownFile(picture)
  return bytes === undefined
    ? refuse('unsupported', `This kind of picture cannot be cut here. ${byHand}`)
    : { bytes, alt: picture.alt }
}

async function done(job: Job): Promise<Answer> {
  if (job.kind === 'office') {
    const read = await readOffice(job.office, job.wish, {
      fonts: await allFonts(),
      next: () => newId(''),
      picture: smallPicture,
    })
    return isRefusal(read) ? { refused: read.refused, message: read.message } : read
  }
  const { reader } = new OpenArtifact(boardType, job.board)
  await formulasOf(reader.frames.values())
  const result =
    job.kind === 'picture'
      ? await picture(reader, job)
      : job.kind === 'file'
        ? await fileOf(reader, job.title, job)
        : job.kind === 'cut'
          ? await cut(reader, job.frame)
          : await faults(reader, job)
  return isRefusal(result) ? { refused: result.refused, message: result.message } : result
}

/** This file runs as a process of its own. A job that goes wrong here cannot stop the server. */
process.on('disconnect', () => process.exit())
process.on('message', (job: Job) => {
  done(job).then(
    (answer) => process.send?.(answer),
    (error: unknown) => {
      console.error('Could not look at a board:', error)
      process.exit(1)
    },
  )
})
