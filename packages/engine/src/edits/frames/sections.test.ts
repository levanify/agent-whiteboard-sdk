import { describe, expect, it } from 'vitest'
import { boards, isRefusal, scene } from '../../index.ts'
import type { RawEdit } from '../../kernel/define/edit.ts'
import type { Frame } from '../../model/frame.ts'
import { accept, ask, type Done, opened, person, type Told, takeBack } from '../../pairs/walk.ts'

function fresh(...edits: RawEdit[]) {
  let made = 0
  const file = boards.create('Plan', {
    context: () => ({ ...person('Ann'), ids: { next: () => `x${++made}` } }),
  })
  const done = file.edit(edits as never)
  if (isRefusal(done)) throw new Error(done.message)
  const bytes = file.save()
  if (isRefusal(bytes)) throw new Error(bytes.message)
  return opened(bytes)
}
const box = (id: string, x: number, y: number, more: object = {}): RawEdit => ({
  ...{ edit: 'addFrame', id, x, y, width: 100, height: 60, label: id, clip: true },
  ...more,
})
const done = (told: Told): Done => {
  if (isRefusal(told)) throw new Error(told.message)
  return told
}
const why = (told: Told): string => (isRefusal(told) ? `${told.refused}: ${told.message}` : 'It was done')
type File = ReturnType<typeof fresh>
/** Where everything is on the board, in the order in which it is drawn. */
const world = (file: File): readonly string[] =>
  [...file.reader.frames.values()].map((frame: Frame) => {
    let x: number = frame.x,
      y: number = frame.y
    for (let up = frame.parent; up !== null; ) {
      const holder = file.reader.frames.get(up)
      if (holder === undefined) throw new Error('No such frame')
      x += holder.x
      y += holder.y
      up = holder.parent
    }
    return `${frame.id} ${x},${y} ${frame.width}x${frame.height} in ${frame.parent}`
  })
const at = (file: File, id: string) => world(file).find((one) => one.startsWith(`${id} `))
const saved = (file: File) => new TextDecoder().decode(file.save())
/** All of the board in the order in which it is drawn. */
const drawn = (file: File) => JSON.stringify(scene(file.reader).map(({ paint: _paint, ...frame }) => frame))

describe('wrapFrames', () => {
  it('puts a section around frames, which stay where they are, and undo takes it away again', () => {
    const file = fresh(box('b_1', 100, 100), box('b_2', 300, 200), box('b_3', 150, 120)),
      before = saved(file)
    const change = done(ask(file, [{ edit: 'wrapFrames', id: 'b_s', ids: ['b_1', 'b_3'], title: 'Now' }]))
    expect(world(file)).toEqual([
      'b_1 100,100 100x60 in b_s',
      'b_s 68,68 214x144 in null',
      'b_3 150,120 100x60 in b_s',
      'b_2 300,200 100x60 in null',
    ])
    expect(file.reader.frames.get('b_s' as never)).toMatchObject({ label: 'Now', style: { preset: 'section' } })
    done(takeBack(file, change))
    expect(saved(file)).toBe(before)
  })
  it('leaves room for the title of a section that it goes around, and says what cannot be wrapped', () => {
    const file = fresh(box('b_1', 100, 100), box('b_2', 300, 100), box('b_3', 0, 0))
    done(ask(file, [{ edit: 'wrapFrames', id: 'b_s', ids: ['b_1'] }]))
    done(ask(file, [{ edit: 'wrapFrames', id: 'b_t', ids: ['b_s', 'b_1'], room: 0 }]))
    const [inner, outer] = ['b_s', 'b_t'].map((id) => file.reader.frames.get(id as never))
    expect(inner?.parent).toBe('b_t')
    expect(inner?.y).toBeGreaterThan(10)
    expect(outer?.parent).toBeNull()
    expect(why(ask(file, [{ edit: 'wrapFrames', ids: ['b_1', 'b_2'] }]))).toContain('are not in the same frame')
    done(ask(file, [{ edit: 'lockFrame', id: 'b_2', locked: true }]))
    expect(why(ask(file, [{ edit: 'wrapFrames', ids: ['b_2', 'b_3'] }]))).toBe(
      'locked: "b_2" (b_2) is locked. Unlock it first',
    )
    expect(why(ask(file, [{ edit: 'wrapFrames', ids: ['b_9'] }]))).toBe('deleted: There is no frame b_9')
  })
  it('goes around the branches of a mind map too, and takes a mind map with it', () => {
    const file = fresh(box('b_1', 0, 0), { edit: 'addBranch', id: 'b_1', parent: null, position: 0, label: 'Far away' })
    done(ask(file, [{ edit: 'wrapFrames', id: 'b_s', ids: ['b_1'] }]))
    expect(at(file, 'b_s')).toBe('b_s -32,-32 438x124 in null')
  })
  it('goes around a whole kanban, but not around one of its cards or lanes', () => {
    const file = fresh(
      { edit: 'addKanban', id: 'b_k', x: 0, y: 0, title: 'Work', columns: [{ id: 'b_c', title: 'To do' }] },
      { edit: 'addCard', id: 'b_a', column: 'b_c', title: 'One' },
      { edit: 'addSwimlanes', id: 'b_p', x: 900, y: 0, title: 'Flow', lanes: [{ id: 'b_l', title: 'Sales' }] },
    )
    expect(why(ask(file, [{ edit: 'wrapFrames', ids: ['b_a'] }]))).toContain('belongs to a kanban or to swimlanes')
    expect(why(ask(file, [{ edit: 'wrapFrames', ids: ['b_l'] }]))).toContain('belongs to a kanban or to swimlanes')
    done(ask(file, [{ edit: 'wrapFrames', id: 'b_s', ids: ['b_k', 'b_p'] }]))
    expect(file.reader.frames.get('b_p' as never)?.parent).toBe('b_s')
    expect(at(file, 'b_p')).toContain('b_p 900,0 ')
  })
})

describe('dissolveFrame', () => {
  it('takes a section away and keeps what is in it, in its layer, and undo brings it back', () => {
    const file = fresh(
      box('b_0', 0, 0),
      box('b_s', 10, 10, { width: 400, height: 300 }),
      box('b_1', 40, 50),
      box('b_2', 60, 70),
      box('b_9', 20, 20),
      { edit: 'reparentFrame', id: 'b_1', parent: 'b_s' },
      { edit: 'reparentFrame', id: 'b_2', parent: 'b_s' },
      { edit: 'stackFrame', id: 'b_9', relativeTo: 'b_0', position: 'above' },
      { edit: 'stackFrame', id: 'b_s', relativeTo: 'b_9', position: 'below' },
    )
    const before = drawn(file)
    const change = done(ask(file, [{ edit: 'dissolveFrame', id: 'b_s' }]))
    expect(world(file)).toEqual([
      'b_0 0,0 100x60 in null',
      'b_1 40,50 100x60 in null',
      'b_2 60,70 100x60 in null',
      'b_9 20,20 100x60 in null',
    ])
    done(takeBack(file, change))
    expect(drawn(file)).toBe(before)
  })
  it('keeps the contents of a section that is in another one there, and says what is in the way', () => {
    const file = fresh(
      box('b_t', 0, 0, { width: 600, height: 600 }),
      box('b_s', 10, 10, { width: 400, height: 300 }),
      box('b_1', 40, 50),
      { edit: 'reparentFrame', id: 'b_1', parent: 'b_s' },
      { edit: 'reparentFrame', id: 'b_s', parent: 'b_t' },
      box('b_2', 900, 0),
      { edit: 'connectFrames', id: 'e_1', from: { id: 'b_2' }, to: { id: 'b_s' } },
    )
    expect(why(ask(file, [{ edit: 'dissolveFrame', id: 'b_2' }]))).toContain('Use deleteFrame')
    expect(why(ask(file, [{ edit: 'dissolveFrame', id: 'b_s' }]))).toContain('Delete the connectors of "b_s"')
    done(
      ask(file, [
        { edit: 'disconnectFrames', id: 'e_1' },
        { edit: 'dissolveFrame', id: 'b_s' },
      ]),
    )
    expect(at(file, 'b_1')).toBe('b_1 40,50 100x60 in b_t')
    done(ask(file, [{ edit: 'lockFrame', id: 'b_1', locked: true }]))
    expect(why(ask(file, [{ edit: 'dissolveFrame', id: 'b_t' }]))).toContain('"b_1" (b_1) is locked')
  })
})

const holding = (more: readonly RawEdit[] = []) =>
  fresh(
    box('b_s', 0, 0, { width: 600, height: 400, clip: false }),
    { edit: 'restyleFrames', ids: ['b_s'], set: { preset: 'section' } },
    box('b_1', 100.1, 100.7),
    box('b_2', 300, 200),
    { edit: 'reparentFrame', id: 'b_1', parent: 'b_s' },
    { edit: 'reparentFrame', id: 'b_2', parent: 'b_s' },
    ...more,
  )

describe('fitFrame', () => {
  it('fits a section to what is in it, which stays where it is also when it is locked', () => {
    const file = holding([{ edit: 'lockFrame', id: 'b_2', locked: true }]),
      before = saved(file)
    const change = done(ask(file, [{ edit: 'fitFrame', id: 'b_s' }]))
    expect(at(file, 'b_s')).toBe('b_s 68,68 364x224 in null')
    expect(at(file, 'b_2')).toBe('b_2 300,200 100x60 in b_s')
    done(takeBack(file, change))
    expect(saved(file)).toBe(before)
  })
  it('refuses a frame with nothing in it, a kanban, a lane and a locked section', () => {
    const file = holding([
      { edit: 'addSwimlanes', id: 'b_p', x: 900, y: 0, title: 'Flow', lanes: [{ id: 'b_l', title: 'Sales' }] },
      { edit: 'lockFrame', id: 'b_s', locked: true },
    ])
    expect(why(ask(file, [{ edit: 'fitFrame', id: 'b_1' }]))).toContain('Nothing is in "b_1"')
    expect(why(ask(file, [{ edit: 'fitFrame', id: 'b_l' }]))).toContain('find their sizes by themselves')
    expect(why(ask(file, [{ edit: 'growFrame', id: 'b_p', grows: true }]))).toContain('find their sizes by themselves')
    expect(why(ask(file, [{ edit: 'fitFrame', id: 'b_s' }]))).toContain('locked: ')
  })
})

describe('a section that grows', () => {
  const growing = holding.bind(undefined, [{ edit: 'growFrame', id: 'b_s', grows: true }])
  it('does so only once somebody asks for it, and saves nothing before that', () => {
    const file = holding()
    done(ask(file, [{ edit: 'moveFrame', id: 'b_2', x: 580, y: 200 }]))
    expect(at(file, 'b_s')).toBe('b_s 0,0 600x400 in null')
    expect(saved(file)).not.toContain('grows')
    done(ask(file, [{ edit: 'growFrame', id: 'b_s', grows: true }]))
    expect(at(file, 'b_s')).toBe('b_s 0,0 712x400 in null')
    done(ask(file, [{ edit: 'growFrame', id: 'b_s', grows: false }]))
    expect(saved(file)).not.toContain('grows')
  })
  it('gets larger with what an edit moves, sizes, adds or puts into it, and undo takes both back', () => {
    for (const edits of [
      [{ edit: 'moveFrame', id: 'b_2', x: 490, y: 200 }],
      [{ edit: 'moveFrame', id: 'b_2', x: -20, y: -30 }],
      [{ edit: 'resizeFrame', id: 'b_2', width: 290, height: 190 }],
      [box('b_3', 550, 370), { edit: 'reparentFrame', id: 'b_3', parent: 'b_s' }],
    ]) {
      const file = growing(),
        before = saved(file),
        change = done(ask(file, edits)),
        [x = 0, y = 0, width = 0, height = 0] =
          at(file, 'b_s')
            ?.match(/-?[\d.]+/g)
            ?.map(Number) ?? []
      expect(width * height, JSON.stringify(edits)).toBeGreaterThan(600 * 400)
      for (const id of ['b_1', 'b_2', 'b_3']) {
        const inside = at(file, id)
          ?.slice(4)
          .match(/-?[\d.]+/g)
          ?.map(Number)
        if (inside === undefined) continue
        const [left = 0, top = 0, wide = 0, high = 0] = inside
        expect([left - x >= 24, top - y >= 24, x + width - left - wide >= 24, y + height - top - high >= 24]).toEqual(
          Array(4).fill(true),
        )
      }
      expect(at(file, 'b_1')).toMatch(/^b_1 100\.\d+,100\.\d+ /)
      done(takeBack(file, change))
      expect(saved(file)).toBe(before)
    }
  })
  it('stays as it is while there is room', () => {
    const file = growing()
    expect(done(ask(file, [{ edit: 'moveFrame', id: 'b_2', x: 400, y: 200 }])).edits).toHaveLength(1)
  })
  it('makes the growing section around it larger too, and leaves a locked one alone', () => {
    const file = growing()
    done(ask(file, [{ edit: 'wrapFrames', id: 'b_t', ids: ['b_s'] }]))
    done(ask(file, [{ edit: 'growFrame', id: 'b_t', grows: true }]))
    done(ask(file, [{ edit: 'moveFrame', id: 'b_2', x: 700, y: 200 }]))
    expect(at(file, 'b_s')).toBe('b_s 0,0 832x400 in b_t')
    expect(at(file, 'b_t')).toMatch(/ 896x/)
    done(ask(file, [{ edit: 'lockFrame', id: 'b_t', locked: true }]))
    expect(why(ask(file, [{ edit: 'moveFrame', id: 'b_2', x: 1000, y: 200 }]))).toContain('locked: ')
  })
  it('takes what two people put at its sides at the same moment, and what one adds while another moves it', () => {
    const ann = growing(),
      bob = opened(ann.save()),
      server = opened(ann.save())
    const hers = done(ask(ann, [{ edit: 'moveFrame', id: 'b_2', x: 700, y: 200 }])),
      his = done(ask(bob, [{ edit: 'moveFrame', id: 'b_1', x: 100, y: 500 }], person('Bob')))
    done(accept(server, hers.edits))
    done(accept(server, his.edits, hers.touched))
    expect(at(server, 'b_s')).toBe('b_s 0,0 832x592 in null')
    // Undoing hers does not take away the room that his needs.
    done(takeBack(server, hers, his.touched))
    expect(at(server, 'b_s')).toBe('b_s 0,0 832x592 in null')
  })
  it('keeps the room for what somebody else put into the part that grew, when that is undone', () => {
    const file = growing()
    const hers = done(ask(file, [{ edit: 'moveFrame', id: 'b_2', x: 700, y: 200 }])),
      his = done(ask(file, [{ edit: 'moveFrame', id: 'b_1', x: 650, y: 100 }], person('Bob')))
    expect(his.edits).toHaveLength(1)
    done(takeBack(file, hers, his.touched))
    expect(at(file, 'b_s')).toBe('b_s 0,0 782x400 in null')
    expect(at(file, 'b_2')).toBe('b_2 300,200 100x60 in b_s')
  })
  it('goes along when one person moves it while another puts something at its side', () => {
    const ann = growing(),
      other = opened(ann.save()),
      late = opened(ann.save())
    const moved = done(ask(other, [{ edit: 'moveFrame', id: 'b_s', x: 5000, y: 0 }]))
    const added = done(
      ask(late, [box('b_3', 550, 370), { edit: 'reparentFrame', id: 'b_3', parent: 'b_s' }], person('Bob')),
    )
    done(accept(ann, moved.edits))
    done(accept(ann, added.edits))
    expect(at(ann, 'b_s')).toBe('b_s 5000,0 682x462 in null')
    expect(at(ann, 'b_3')).toBe('b_3 5550,370 100x60 in b_s')
  })
})

describe('resizeFrame with proportions', () => {
  it('keeps the width, and gets larger where the contents need it', () => {
    const file = holding(),
      size = (proportions: string) => {
        const change = done(ask(file, [{ edit: 'resizeFrame', id: 'b_s', proportions }])),
          is = at(file, 'b_s')
        done(takeBack(file, change))
        return is
      }
    expect(size('16:9')).toBe('b_s 0,0 600x337.5 in null')
    expect(size('4:3')).toBe('b_s 0,0 600x450 in null')
    expect(size('1:1')).toBe('b_s 0,0 600x600 in null')
    expect(size('A4')).toBe('b_s 0,0 600x848.5 in null')
    expect(size('A4 landscape')).toBe('b_s 0,0 600x424.25 in null')
    done(ask(file, [{ edit: 'moveFrame', id: 'b_2', x: 300, y: 640 }]))
    expect(size('1:1')).toBe('b_s 0,0 724x724 in null')
    expect(why(ask(file, [{ edit: 'resizeFrame', id: 'b_s', proportions: '1:1', width: 5 }]))).toContain(
      'Give a width and a height, or proportions',
    )
  })
})
