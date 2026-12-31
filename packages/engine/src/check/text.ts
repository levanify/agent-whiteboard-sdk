import type { FontBook } from '../drawing/fonts/font-book.ts'
import { mustBe } from '../kernel/define/must-be.ts'
import { cardLayout } from '../layout/card.ts'
import { formulaProblem } from '../layout/formula.ts'
import { areaOf, meet } from '../layout/free-place.ts'
import { labelLayout, plain } from '../layout/label.ts'
import { widthOf } from '../layout/measure.ts'
import { type Placed, type PlacedBoard, roomOf, seeThrough } from '../layout/placed-board.ts'
import { scheduleHeight } from '../layout/schedule.ts'
import { tableSize } from '../model/filter.ts'
import { contentName } from '../model/restyle.ts'
import { style as styles } from '../model/style.ts'
import type { Region } from '../model/viewport.ts'
import type { Finding } from './finding.ts'

/** The smallest letters a fix may choose. */
const smallest = 11
const letter = /[\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}\p{Nd}]/u

type Laid = ReturnType<typeof labelLayout>
/** A word that had to be broken in two because the frame is narrower than it. */
const breaksWord = ({ layout }: Laid): boolean =>
  layout.lines.some(({ line, laid }) => {
    const { text } = laid.shaped
    return (
      !line.ended && line.to < text.length && letter.test(text[line.to - 1] ?? '') && letter.test(text[line.to] ?? '')
    )
  })
/** A long word made the letters of the whole label smaller than anybody would choose. */
const isTiny = ({ look, asked }: Laid): boolean => look.size < Math.min(asked, smallest)
const fits = (laid: Laid): boolean =>
  laid.isTitle
    ? laid.layout.lines.length === 1
    : laid.layout.overflow <= laid.look.size * 0.2 && !breaksWord(laid) && !isTiny(laid)

/** Adds up word by word, which is much faster than laying the text out. Only labels near the limit need that. */
function surelyFits(fonts: FontBook, frame: Placed): boolean {
  const { label, width, height, style = plain } = frame,
    { bold, italic, size, font = 'Arial' } = style
  // Tags and reactions take some of its room, and a part of it can be bold.
  if (frame.tags !== undefined || frame.reactions !== undefined || frame.runs !== undefined) return false
  // Every other shape has less room for its label.
  if (style.outline !== undefined || (style.preset !== 'rect' && style.preset !== 'note') || style.list !== undefined)
    return false
  const border = style.borderWidth ?? 1,
    room = (width * 0.88 - border) * 0.96
  const wide = (word: string) => fonts.width(word, { family: font, bold, italic }) * size
  let lines = 0
  for (const row of label.split(/\r\n?|\n/)) {
    let used = Infinity
    for (const word of row.split(/\s+/)) {
      const own = wide(word)
      if (own > room) return false
      if (used + size * 0.3 + own <= room) used += size * 0.3 + own
      else {
        lines++
        used = own
      }
    }
  }
  return lines * size * 1.2 <= height * 0.88 - border
}

function tooSmall(view: PlacedBoard, fonts: FontBook, frame: Placed): Finding | undefined {
  if (frame.entity !== 'sequence' && surelyFits(fonts, frame)) return undefined
  const laid = labelLayout(frame, fonts)
  if (fits(laid)) return undefined
  const fix = roomier(view, fonts, frame),
    name = view.name(frame)
  return {
    fault: 'text',
    ids: [frame.id],
    says: laid.isTitle
      ? `The title of ${name} is longer than the section is wide, so its end is not shown`
      : breaksWord(laid)
        ? `${name} is too narrow for its label, so a word is broken`
        : isTiny(laid)
          ? `${name} is too narrow for its label, so its letters are smaller than they should be`
          : `The label of ${name} needs ${Math.ceil(laid.layout.height)} units of height and has ${Math.floor(laid.frame.height)}, so part of it is cut off`,
    ...(fix === undefined ? {} : { fix: [fix] }),
  }
}
/** A larger frame if there is room for one, or else smaller letters. */
function roomier(view: PlacedBoard, fonts: FontBook, frame: Placed): NonNullable<Finding['fix']>[number] | undefined {
  if (!view.mayChange(frame)) return undefined
  const under = view.home(frame),
    home = under && roomOf(under),
    ten = (n: number) => Math.ceil(n / 10) * 10
  for (const wider of view.isGiven(frame.id) ? [] : [1, 1.25, 1.5, 2, 3]) {
    const width = wider === 1 ? frame.width : ten(frame.width * wider)
    let height: number = frame.height,
      laid = labelLayout({ ...frame, width }, fonts)
    // What a shape leaves for its label does not grow evenly with it.
    for (let step = 0; step < 4 && !fits(laid) && !laid.isTitle && !breaksWord(laid); step++) {
      height = ten((height * (laid.layout.height + 4)) / laid.frame.height)
      laid = labelLayout({ ...frame, width, height }, fonts)
    }
    if (!fits(laid) || height > 4 * frame.height) continue
    const place = { left: frame.x, top: frame.y, right: frame.x + width, bottom: frame.y + height }
    const staysIn =
      home === undefined ||
      (place.left >= home.left - 1 &&
        place.top >= home.top - 1 &&
        place.right <= home.right &&
        place.bottom <= home.bottom)
    if (!staysIn || view.inTheWay(frame, place, home).length > 0) continue
    view.give(frame, place)
    return { edit: 'resizeFrame', id: frame.id, width, height }
  }
  const style = frame.style ?? plain
  for (let less = Math.ceil(style.size) - 1; less >= smallest; less--) {
    const laid = labelLayout({ ...frame, style: { ...style, size: sizeOf(less) } }, fonts)
    if (fits(laid)) return { edit: 'restyleFrames', ids: [frame.id], set: { size: less } }
  }
  return undefined
}
const sizeOf = (size: number) => mustBe(styles.fields.size, size)

/** Where the letters of a label are drawn. */
function written(frame: Placed, fonts: FontBook): Region {
  const { layout, frame: box, align, vertical } = labelLayout(frame, fonts),
    wide = Math.min(box.width, Math.max(...layout.lines.map(({ line }) => line.start + line.width))),
    high = Math.min(box.height, layout.height)
  const share = align === 'left' ? 0 : align === 'right' ? 1 : 0.5,
    down = vertical === 'top' ? 0 : vertical === 'bottom' ? 1 : 0.5
  const left = frame.x + box.x + (box.width - wide) * share,
    top = frame.y + box.y + (box.height - high) * down
  return { left, top, right: left + wide, bottom: top + high }
}
/** A label can stand where the frames that lie on it are. Then it is better at an edge. */
function underOthers(view: PlacedBoard, fonts: FontBook, frame: Placed): Finding | undefined {
  // The title of a section is above it, and few frames have others on them.
  if (frame.style?.preset === 'section' || frame.entity === 'sequence') return undefined
  const on = view
    .at(frame.paint)
    .filter(
      (other) =>
        other.order > frame.order &&
        !view.isInk(other) &&
        (view.liesOn(other, frame) || view.above(other).includes(frame.id)),
    )
  if (on.length === 0) return undefined
  const over = (box: Region) => on.filter(({ paint }) => meet(paint, box, 2)),
    covering = over(written(frame, fonts))
  if (covering.length === 0) return undefined
  const style = frame.style ?? plain,
    isStill = !on.some(({ id }) => view.isGiven(id)) && view.mayChange(frame)
  const better = !isStill
    ? undefined
    : (['top', 'bottom'] as const)
        .flatMap((verticalAlign) => (['left', 'center', 'right'] as const).map((align) => ({ align, verticalAlign })))
        .find((at) => over(written({ ...frame, style: { ...style, ...at } }, fonts)).length === 0)
  const says = `The label of ${view.name(frame)} is behind ${view.names(covering)}`
  return {
    fault: 'text',
    ids: [frame.id, ...covering.map(({ id }) => id)],
    ...(better === undefined
      ? { says: `${says}. Move what covers it, or make this a section, which has its label above it` }
      : { says, fix: [{ edit: 'restyleFrames', ids: [frame.id], set: better }] }),
  }
}

/** The size that all of a table, a schedule or a card takes. */
function needed({ width, label, matrix, calendar, card, tags }: Placed) {
  if (matrix !== undefined) return matrix.plot === undefined ? tableSize(matrix) : undefined
  if (calendar !== undefined) return { width, height: scheduleHeight(calendar) }
  return card && { width, height: cardLayout({ label, width, card, tags }).height }
}
function cutOff(view: PlacedBoard, frame: Placed, content: string): Finding | undefined {
  const size = needed(frame)
  if (size === undefined) return undefined
  const width = Math.ceil(size.width),
    height = Math.ceil(size.height)
  if (width <= frame.width + 1 && height <= frame.height + 1) return undefined
  const larger = { width: Math.max(width, frame.width), height: Math.max(height, frame.height) }
  const place = { left: frame.x, top: frame.y, right: frame.x + larger.width, bottom: frame.y + larger.height }
  const under = view.home(frame),
    says = `The ${content} in ${view.name(frame)} needs ${width} x ${height} and its frame is ${Math.floor(frame.width)} x ${Math.floor(frame.height)}, so part of it is cut off`
  const isFree =
    !view.isGiven(frame.id) && view.mayMove(frame) && view.inTheWay(frame, place, under && roomOf(under)).length === 0
  if (isFree) view.give(frame, place)
  const fix = isFree ? { edit: 'resizeFrame', id: frame.id, ...larger } : view.tidy(frame)
  return { fault: 'text', ids: [frame.id], says, ...(fix === undefined ? {} : { fix: [fix] }) }
}
/** A small note can stand on a corner of a card, but what is large hides its words. */
function hiddenCard(view: PlacedBoard, frame: Placed): Finding | undefined {
  const { paint, order, card } = frame
  if (card === undefined) return undefined
  const over = view
    .at(paint)
    .filter((other) => other.order > order && !view.isInk(other) && !seeThrough(other) && view.liesOn(other, frame))
    .filter((other) => areaOf(other.paint) > areaOf(paint) / 4)
  if (over.length === 0) return undefined
  return {
    fault: 'text',
    ids: [frame.id, ...over.map(({ id }) => id)],
    says: `The words of the card ${view.name(frame)} are behind ${view.names(over)}. Move what covers them`,
  }
}
/** These titles have one line, which ends in dots if there is no room for all of it. */
function longTitle(view: PlacedBoard, frame: Placed, content: string): Finding | undefined {
  const says = frame.chart?.plot.title ?? frame.matrix?.plot?.title ?? frame.label
  if (frame.card !== undefined || (frame.matrix !== undefined && frame.matrix.plot === undefined)) return undefined
  return widthOf(says, 14, true) <= frame.width - 24
    ? undefined
    : {
        fault: 'text',
        ids: [frame.id],
        says: `The title of the ${content} ${view.name(frame)} is longer than it is wide, so its end is not shown`,
      }
}

function badFormula(view: PlacedBoard, frame: Placed): Finding | undefined {
  const problem = frame.formula === undefined ? undefined : formulaProblem(frame.formula)
  return problem === undefined
    ? undefined
    : {
        fault: 'text',
        ids: [frame.id],
        says: `The formula of ${view.name(frame)} does not work: ${problem}. Write it again with setFormula`,
      }
}

/** Labels, tables, schedules and cards that cannot be read completely. */
export function text(view: PlacedBoard, fonts: FontBook): Finding[] {
  return view.frames.flatMap((frame) => {
    const content = contentName(frame)
    const found =
      content !== undefined
        ? [
            badFormula(view, frame),
            cutOff(view, frame, content),
            longTitle(view, frame, content),
            hiddenCard(view, frame),
          ]
        : frame.artwork !== undefined || frame.label.trim() === ''
          ? []
          : [tooSmall(view, fonts, frame), underOthers(view, fonts, frame)]
    return found.filter((one) => one !== undefined)
  })
}
