import { firstStyle } from '../../model/style.ts'
import {
  at,
  attribute,
  child,
  childrenOf,
  type Element,
  elementsOf,
  everyElement,
  flagAt,
  numberAt,
  textOf,
} from '../../xml/element.ts'
import type { Notes } from '../notes.ts'
import { colourIn, themeColours, usualMeans } from './colours.ts'
import type { OfficePackage } from './package.ts'
import type { WithPicture } from './pictures.ts'
import { type Fill, fillIn, perUnit } from './shape-looks.ts'
import { SlideShapes, type Theme } from './slide-shapes.ts'
import type { Tall } from './tall.ts'
import { Unreadable } from './unreadable.ts'

const mostSlides = 1_000,
  mostTogether = 200,
  inRow = 5,
  gap = 80,
  titleRoom = 60

export interface SlideName {
  readonly name: string
  readonly isHidden: boolean
}
interface Listed {
  readonly part: string
  readonly page: Element | undefined
}
async function slidesIn(file: OfficePackage): Promise<readonly Listed[]> {
  const deck = await file.xml(file.main),
    relations = await file.relations(file.main),
    ids = childrenOf(child(deck, 'p:sldIdLst'), 'p:sldId')
  if (ids.length > mostSlides)
    throw new Unreadable('too_large', `Choose a presentation with at most ${mostSlides} slides`)
  const slides: Listed[] = []
  for (const one of ids) {
    const part = relations.get(attribute(one, 'r:id') ?? '')
    if (part !== undefined && !part.isOutside) slides.push({ part: part.target, page: await file.xml(part.target) })
  }
  if (slides.length === 0) throw new Unreadable('invalid', 'There are no slides in this file')
  return slides
}
function titleOf(page: Element | undefined): string | undefined {
  for (const shape of childrenOf(at(page, 'p:cSld', 'p:spTree'), 'p:sp')) {
    const type = attribute(at(shape, 'p:nvSpPr', 'p:nvPr', 'p:ph'), 'type')
    if (type !== 'title' && type !== 'ctrTitle') continue
    const lines = childrenOf(child(shape, 'p:txBody'), 'a:p').map((one) =>
      [...everyElement(one)]
        .filter(({ name }) => name === 'a:t')
        .map(textOf)
        .join(''),
    )
    const title = lines.join(' ').replaceAll(/\s+/g, ' ').trim()
    if (title !== '') return title.slice(0, 200).toWellFormed()
  }
  return undefined
}
const isHidden = ({ page }: Listed): boolean => flagAt(page, 'show') === false

export async function slideNames(file: OfficePackage): Promise<readonly SlideName[]> {
  return (await slidesIn(file)).map((slide, index) => ({
    name: titleOf(slide.page) ?? `Slide ${index + 1}`,
    isHidden: isHidden(slide),
  }))
}

interface Background {
  readonly fill: Fill
  readonly part: string
}
class Deck {
  readonly #file: OfficePackage
  readonly #themes = new Map<string, Promise<Theme>>()
  constructor(file: OfficePackage) {
    this.#file = file
  }
  async themeOf(page: Element | undefined, layoutPart: string | undefined, masterPart: string | undefined) {
    const file = this.#file,
      layout = layoutPart === undefined ? undefined : await file.xml(layoutPart),
      key = `${layoutPart}|${masterPart}`,
      shared = this.#themes.get(key) ?? this.#theme(layout, masterPart)
    this.#themes.set(key, shared)
    const theme = await shared,
      own = at(page, 'p:clrMapOvr', 'a:overrideClrMapping')
    return own === undefined ? theme : { ...theme, palette: { ...theme.palette, means: own.attributes } }
  }
  async #theme(layout: Element | undefined, masterPart: string | undefined): Promise<Theme> {
    const file = this.#file,
      master = masterPart === undefined ? undefined : await file.xml(masterPart),
      part = masterPart === undefined ? undefined : await file.related(masterPart, 'theme'),
      theme = part === undefined ? undefined : await file.xml(part),
      fonts = at(theme, 'a:themeElements', 'a:fontScheme'),
      fontOf = (name: string) => attribute(at(fonts, name, 'a:latin'), 'typeface') ?? 'Arial'
    return {
      palette: {
        theme: themeColours(theme),
        means: {
          ...usualMeans,
          ...child(master, 'p:clrMap')?.attributes,
          ...at(layout, 'p:clrMapOvr', 'a:overrideClrMapping')?.attributes,
        },
      },
      fonts: { major: fontOf('a:majorFont'), minor: fontOf('a:minorFont') },
      layout,
      master,
      usual: child(await file.xml(file.main), 'p:defaultTextStyle'),
    }
  }
}
/** What is said about the back of a slide, by itself, its layout or its master. */
function backgroundOf(pages: readonly (readonly [Element | undefined, string])[], theme: Theme, notes: Notes) {
  for (const [page, part] of pages) {
    const said = at(page, 'p:cSld', 'p:bg'),
      fill = fillIn(child(said, 'p:bgPr'), theme.palette, notes) ?? colourIn(child(said, 'p:bgRef'), theme.palette)
    if (fill !== undefined) return { fill, part } satisfies Background
  }
  return undefined
}

/** These slides as sections with everything that is on them, in rows. The first gets the number `from` among the slides. */
export async function readSlides(
  file: OfficePackage,
  asked: readonly number[] | undefined,
  from: number,
  notes: Notes,
  next: () => number,
  tall: Tall,
) {
  const all = await slidesIn(file),
    size = child(await file.xml(file.main), 'p:sldSz'),
    width = Math.max(40, (numberAt(size, 'cx') ?? 12_192_000) / perUnit),
    height = Math.max(40, (numberAt(size, 'cy') ?? 6_858_000) / perUnit)
  const numbered = all.map((slide, index) => ({ ...slide, number: index + 1 })),
    chosen =
      asked === undefined
        ? numbered.filter((slide) => !isHidden(slide))
        : numbered.filter(({ number }) => asked.includes(number))
  if (asked?.some((number) => numbered[number - 1] === undefined))
    throw new Unreadable('invalid', `This presentation has the slides 1 to ${all.length}`)
  if (chosen.length === 0) throw new Unreadable('invalid', 'Choose at least one slide')
  if (chosen.length > mostTogether)
    throw new Unreadable(
      'too_large',
      `Choose at most ${mostTogether} slides at a time. This presentation has ${all.length}`,
    )
  const hidden = asked === undefined ? all.length - chosen.length : 0
  if (hidden > 0)
    notes.add(`${hidden} hidden ${hidden === 1 ? 'slide is' : 'slides are'} not here. Choose them to have them too`)

  const deck = new Deck(file),
    drafts: WithPicture[] = [],
    connectors: SlideShapes['connectors'] = []
  for (const [index, { part, page, number }] of chosen.entries()) {
    file.clock.check()
    const layoutPart = await file.related(part, 'slideLayout'),
      masterPart = layoutPart === undefined ? undefined : await file.related(layoutPart, 'slideMaster'),
      theme = await deck.themeOf(page, layoutPart, masterPart)
    const id = `b_${next()}`,
      x = (index % inRow) * (width + gap),
      y = Math.floor(index / inRow) * (height + gap + titleRoom),
      { layout, master } = theme
    const back = backgroundOf(
        [
          [page, part],
          [layout, layoutPart ?? ''],
          [master, masterPart ?? ''],
        ],
        theme,
        notes,
      ),
      picture =
        back !== undefined && typeof back.fill === 'object' && 'picture' in back.fill ? back.fill.picture : undefined,
      said = await notesOf(file, part, notes)
    drafts.push({
      id,
      parent: null,
      x,
      y,
      width,
      height,
      label: titleOf(page) ?? `Slide ${number}`,
      clip: true,
      locked: false,
      style: {
        ...firstStyle('section'),
        size: 24,
        fill: back !== undefined && typeof back.fill === 'object' && 'hex' in back.fill ? back.fill.hex : '#ffffff',
      },
      slide: from + index,
      ...(said === undefined ? {} : { speakerNotes: said }),
    })
    if (back !== undefined && picture !== undefined) {
      const target = (await file.relations(back.part)).get(attribute(child(picture, 'a:blip'), 'r:embed') ?? '')
      if (target?.isOutside === false)
        drafts.push({
          ...{
            id: `b_${next()}`,
            parent: id,
            x: 0,
            y: 0,
            width,
            height,
            label: 'Background',
            clip: true,
            locked: false,
          },
          shown: { part: target.target },
        })
    }
    const shapes = new SlideShapes(file, theme, notes, { id, x, y }, next, tall)
    if (flagAt(page, 'showMasterSp') !== false) {
      if (masterPart !== undefined && flagAt(layout, 'showMasterSp') !== false)
        await shapes.addAll(master, masterPart, true)
      if (layoutPart !== undefined) await shapes.addAll(layout, layoutPart, true)
    }
    await shapes.addAll(page, part, false)
    shapes.addLines()
    drafts.push(...shapes.drafts)
    connectors.push(...shapes.connectors)
    if (
      at(page, 'p:timing', 'p:tnLst') !== undefined &&
      [...everyElement(page ?? nothing)].some(({ name }) => /^p:(?:anim|set$)/.test(name))
    )
      notes.add('Things that move or appear one after another are there from the start')
    if ((await file.related(part, 'comments')) !== undefined) notes.add('Comments on a slide')
  }
  return { drafts, connectors }
}
const nothing: Element = { name: '', attributes: {}, children: [] }

const mostNotes = 10_000
async function notesOf(file: OfficePackage, slide: string, notes: Notes): Promise<string | undefined> {
  const part = await file.related(slide, 'notesSlide'),
    page = part === undefined ? undefined : await file.xml(part),
    tree = at(page, 'p:cSld', 'p:spTree'),
    body = (tree === undefined ? [] : elementsOf(tree)).find(
      (one) => attribute(at(one, 'p:nvSpPr', 'p:nvPr', 'p:ph'), 'type') === 'body',
    )
  const text = childrenOf(child(body, 'p:txBody'), 'a:p')
    .map((paragraph) =>
      elementsOf(paragraph)
        .map((one) => (one.name === 'a:br' ? '\n' : textOf(child(one, 'a:t'))))
        .join(''),
    )
    .join('\n')
    .trim()
  if (text.length > mostNotes) notes.add(`Speaker notes are cut after ${mostNotes} letters`)
  return text === '' ? undefined : text.slice(0, mostNotes).toWellFormed()
}
