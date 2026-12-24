import { readFile } from 'node:fs/promises'
import { describe, expect, it } from 'vitest'
import {
  boards,
  checkBoard,
  copyBoard,
  describeBoard,
  differences,
  extentOf,
  find,
  isRefusal,
  loadFonts,
  mapDiagram,
  mapNodes,
  scene,
  vector,
} from '../../index.ts'
import type { RawEdit } from '../../kernel/define/edit.ts'
import { accept, ask, type Done, opened, person, type Told, takeBack } from '../../pairs/walk.ts'

const fonts = await loadFonts((name) => readFile(new URL(`../../../fonts/${name}`, import.meta.url)))
const done = (told: Told): Done => {
  if (isRefusal(told)) throw new Error(told.message)
  return told
}
const why = (told: Told): string => (isRefusal(told) ? `${told.refused}: ${told.message}` : 'It was done')
const branch = (id: string, parent: string | null, position: number, label = id.slice(2)): RawEdit => ({
  ...{ edit: 'addBranch', id: 'b_1', branch: id, parent, position, label },
})
/** One, with Two and Three under it and Four under Three, and Five and Six. */
function map(...more: RawEdit[]) {
  let made = 0
  const file = boards.create('Plan', {
    context: () => ({ ...person('Ann'), ids: { next: () => `x${++made}` } }),
  })
  const edits: RawEdit[] = [
    { edit: 'addFrame', id: 'b_1', x: 0, y: 0, width: 160, height: 60, label: 'Plan', clip: false },
    ...[branch('n_One', null, 0), branch('n_Two', 'n_One', 0), branch('n_Three', 'n_One', 1)],
    ...[branch('n_Four', 'n_Three', 0), branch('n_Five', null, 1), branch('n_Six', null, 2)],
    ...more,
  ]
  const made1 = file.edit(edits as never)
  if (isRefusal(made1)) throw new Error(made1.message)
  const bytes = file.save()
  if (isRefusal(bytes)) throw new Error(bytes.message)
  return opened(bytes)
}
type File = ReturnType<typeof map>
const frameOf = (file: File) => {
  const [frame] = scene(file.reader)
  if (frame === undefined) throw new Error('No map')
  return frame
}
const places = (file: File) => mapNodes(frameOf(file)).map(({ label, x, y }) => `${label} ${x},${y}`)
const saved = (file: File) => new TextDecoder().decode(file.save())
const everywhere = { left: -Infinity, right: Infinity, top: -Infinity, bottom: Infinity }
const look = (more: object): RawEdit => ({ edit: 'styleBranch', id: 'b_1', ...more })
const lay = (more: object): RawEdit => ({ edit: 'setMindMap', id: 'b_1', ...more })

describe('styleBranch', () => {
  it('folds a branch for everybody, says how many it hides, and unfolds it again', () => {
    const file = map(),
      before = saved(file)
    const change = done(ask(file, [look({ branch: 'n_One', collapsed: true })]))
    expect(places(file)).toEqual(['One 320,30', 'Five 320,110', 'Six 320,190'])
    expect(mapDiagram(frameOf(file), everywhere).map(({ badge }) => badge?.says)).toEqual(['3', undefined, undefined])
    expect(mapNodes(frameOf(opened(file.save())))[0]?.hides).toBe(3)
    done(takeBack(file, change))
    expect(saved(file)).toBe(before)
    done(ask(file, [look({ branch: 'n_One', collapsed: true })]))
    done(ask(file, [look({ branch: 'n_One', collapsed: false })]))
    expect(saved(file)).toBe(before)
  })
  it('folds all of them at once, and only those that something hangs on', () => {
    const file = map()
    done(ask(file, [look({ collapsed: true })]))
    expect(
      frameOf(file)
        .branches?.filter(({ collapsed }) => collapsed)
        .map(({ label }) => label),
    ).toEqual(['One', 'Three'])
    done(ask(file, [look({ branch: 'n_One', collapsed: false })]))
    expect(mapNodes(frameOf(file)).map(({ label, hides }) => [label, hides])).toEqual([
      ...[
        ['One', undefined],
        ['Two', undefined],
        ['Three', 1],
      ],
      ...[
        ['Five', undefined],
        ['Six', undefined],
      ],
    ])
    done(ask(file, [look({ collapsed: false })]))
    expect(places(file)).toHaveLength(6)
  })
  it('gives a colour to a branch and what hangs on it, until one has its own', () => {
    const file = map(),
      before = saved(file)
    done(
      ask(file, [
        look({ branch: 'n_One', colour: '#c22f2f', bold: true }),
        look({ branch: 'n_Three', colour: '#11734a' }),
      ]),
    )
    const seen = () =>
      mapDiagram(frameOf(file), everywhere).map(({ node, look: { stroke } }) => `${node.label} ${stroke}`)
    expect(seen()).toEqual([
      ...['One #c22f2f', 'Two #c22f2f', 'Three #11734a', 'Four #11734a', 'Five #496581', 'Six #496581'],
    ])
    expect(
      frameOf(file)
        .branches?.filter(({ bold }) => bold)
        .map(({ label }) => label),
    ).toEqual(['One'])
    done(ask(file, [look({ colour: null, bold: false })]))
    expect(saved(file)).toBe(before)
  })
  it('says why it cannot', () => {
    const file = map({ edit: 'addFrame', id: 'b_2', x: 0, y: 900, width: 90, height: 60, label: 'Note', clip: true })
    expect(why(ask(file, [look({ branch: 'n_Five', collapsed: true })]))).toBe(
      'invalid: Nothing hangs on it, so there is nothing to fold',
    )
    expect(why(ask(file, [look({ branch: 'n_9', bold: true })]))).toContain('no such branch')
    expect(why(ask(file, [look({ branch: 'n_One' })]))).toBe('invalid: Give collapsed, colour or bold')
    expect(why(ask(file, [look({ branch: 'n_One', colour: 'red' })]))).toContain('#e0457b')
    expect(why(ask(file, [{ edit: 'styleBranch', id: 'b_2', collapsed: true }]))).toContain('has no mind map')
    done(ask(file, [{ edit: 'lockFrame', id: 'b_1', locked: true }]))
    expect(why(ask(file, [look({ branch: 'n_One', collapsed: true })]))).toContain('ocked')
    expect(why(ask(file, [lay({ layout: 'left' })]))).toContain('ocked')
  })
  it('does not stay folded once nothing hangs on it, so that the next branch there is seen', () => {
    const file = map(look({ branch: 'n_Three', collapsed: true }))
    done(ask(file, [{ edit: 'deleteBranch', id: 'b_1', branch: 'n_Four' }]))
    done(ask(file, [branch('n_New', 'n_Three', 0)]))
    expect(mapNodes(frameOf(file)).map(({ label }) => label)).toContain('New')
  })
  it('is not lost between two people: the later one is told, and undo leaves what the other did', () => {
    const file = map(),
      late = opened(file.save())
    const hers = done(ask(file, [look({ branch: 'n_One', collapsed: true })])),
      his = done(ask(late, [{ edit: 'renameBranch', id: 'b_1', branch: 'n_Five', label: 'By Bob' }], person('Bob')))
    expect(why(accept(file, his.edits))).toContain('changed_since')
    const moved = done(ask(file, [{ edit: 'moveFrame', id: 'b_1', x: 50, y: 0 }], person('Bob')))
    done(takeBack(file, hers, moved.touched))
    expect(places(file)[0]).toBe('One 370,70')
    expect(places(file)).toHaveLength(6)
  })
})

describe('setMindMap', () => {
  it('grows to the left, to both sides or down, and saves nothing for the usual way', () => {
    const file = map(),
      before = saved(file)
    done(ask(file, [lay({ layout: 'left' })]))
    expect(places(file)).toEqual([
      ...['One -160,70', 'Two -400,30', 'Three -400,110', 'Four -640,110', 'Five -160,190', 'Six -160,270'],
    ])
    done(ask(file, [lay({ layout: 'both' })]))
    expect(places(file)).toEqual([
      ...['One 320,70', 'Two 560,30', 'Three 560,110', 'Four 800,110', 'Five -160,30', 'Six -160,110'],
    ])
    done(ask(file, [lay({ layout: 'down' })]))
    expect(places(file)).toEqual([
      ...['One -112,140', 'Two -208,250', 'Three -16,250', 'Four -16,360', 'Five 176,140', 'Six 368,140'],
    ])
    const change = done(ask(file, [lay({ line: 'curved' })]))
    expect(frameOf(file).mapStyle).toEqual({ layout: 'down', line: 'curved' })
    done(takeBack(file, change))
    expect(frameOf(file).mapStyle).toEqual({ layout: 'down' })
    done(ask(file, [lay({ layout: 'right', line: 'elbow' })]))
    expect(saved(file)).toBe(before)
  })
  it('draws each kind of line from the side that faces the branch', () => {
    const file = map(),
      line = (more: object) => {
        done(ask(file, [lay(more)]))
        return mapDiagram(frameOf(file), everywhere)[0]?.path
      }
    expect(line({ line: 'elbow' })).toBe('M-160 -40H-104V0H-84M-91 -4L-84 0L-91 4')
    expect(line({ layout: 'left' })).toBe('M160 -40H104V0H84M91 4L84 0L91 -4')
    expect(line({ line: 'curved' })).toBe('M160 -40C122 -40 122 0 84 0M91 4L84 0L91 -4')
    expect(line({ layout: 'down', line: 'elbow' })).toBe('M192 -80V-46H0V-26M4 -33L0 -26L-4 -33')
    expect(line({ line: 'straight' })).toMatch(/^M192 -80L0 -26M/)
  })
  it('refuses a frame without a mind map, and an edit that says nothing', () => {
    const file = map({ edit: 'addFrame', id: 'b_2', x: 0, y: 900, width: 90, height: 60, label: 'Note', clip: true })
    expect(why(ask(file, [{ edit: 'setMindMap', id: 'b_2', layout: 'left' }]))).toContain('has no mind map')
    expect(why(ask(file, [lay({})]))).toBe('invalid: Give a layout or a line')
  })
})

describe('what is folded away', () => {
  const folded = () => map(look({ branch: 'n_One', collapsed: true, colour: '#c22f2f' }), lay({ layout: 'left' }))
  it('is told to agents, with no place, and the folded branch says how many', () => {
    const [frame] = describeBoard(folded().reader).frames
    expect(frame).toMatchObject({
      mapStyle: { layout: 'left' },
      mindMap: [
        { label: 'One', x: -160, y: 30, collapsed: true, colour: '#c22f2f', hides: 3 },
        { label: 'Two', folded: true },
        { label: 'Three', folded: true },
        { label: 'Four', folded: true },
        { label: 'Five', y: 110 },
        { label: 'Six' },
      ],
    })
    expect(JSON.stringify(frame)).not.toContain('"way"')
  })
  it('is found, first at the folded branch and then in its own place', () => {
    const { reader } = folded()
    expect(find(reader, { text: 'four' })).toMatchObject([
      { key: 'b_1/n_Four', folded: 'n_One', box: { x: -244, y: 4 } },
    ])
    const [open] = find(reader, { text: 'four', open: new Set(['b_1/n_One']) })
    expect(open?.box.x).toBe(-724)
    expect(open?.folded).toBeUndefined()
  })
  it('takes no room and is not in the way of other frames', () => {
    const beside: RawEdit = {
      ...{ edit: 'addFrame', id: 'b_2', x: 480, y: 0, width: 160, height: 200, label: 'Beside', clip: true },
    }
    const file = map(beside),
      faults = () => checkBoard(file.reader, fonts).map(({ says }) => says)
    expect(faults().join()).toContain('The branches of')
    done(ask(file, [look({ branch: 'n_One', collapsed: true })]))
    expect(faults().join()).not.toContain('The branches of')
    expect(extentOf(frameOf(file)).width).toBe(404 + 4 + 20)
  })
  it('stays folded in a copy of the board, and comparing versions says what was done', () => {
    const file = folded(),
      about = (frame: ReturnType<typeof frameOf> | undefined) => [
        frame?.mapStyle,
        frame?.branches?.map(({ label, collapsed, colour }) => [label, collapsed, colour]),
      ]
    const own = about(frameOf(file))
    let made = 0
    const copy = copyBoard(file.save(), 'Copy', () => `c${++made}`)
    if (isRefusal(copy)) throw new Error(copy.message)
    expect(about(frameOf(opened(copy)))).toEqual(own)
    expect(differences(map().reader, file.reader).map(({ says }) => says)).toEqual([
      'Changed the mind map “Plan”: folded “One”, coloured “One”, laid it out in another way',
    ])
  })
  it('is not in a picture, which has the number', () => {
    const made = vector(folded().reader, { x: -700, y: -50, width: 900, height: 400 }, fonts)
    if (isRefusal(made)) throw new Error(made.message)
    const svg = new TextDecoder().decode(made.bytes)
    expect(svg).toContain('>One<')
    expect(svg).toContain('>3<')
    expect(svg).toContain('stroke="#c22f2f"')
    expect(svg).not.toContain('>Four<')
  })
})
