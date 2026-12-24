import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { board, loadFonts } from '@agent-whiteboard/engine'
import type { BoardEditor, MemoryBoard } from '@agent-whiteboard/react'
import babel from '@rolldown/plugin-babel'
import react, { reactCompilerPreset } from '@vitejs/plugin-react'
import { createServer, type ViteDevServer } from 'vite'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { changes, type SmallElement, smallPage } from './small-page.ts'

const across = 20,
  down = 15
/** 300 frames of several kinds, with a line between every second pair of neighbours. */
function manyFrames(): Uint8Array {
  const frames = Array.from({ length: across * down }, (_, i) => ({
    id: `b_${i}`,
    parent: null,
    x: (i % across) * 200,
    y: Math.floor(i / across) * 160,
    width: 160,
    height: 100,
    label: `Frame ${i}`,
    clip: true,
    locked: false,
    ...(i % 5 === 0
      ? { matrix: { columns: [{ id: 'c_1', label: 'A', width: 160 }], rows: [{ id: 'r_1', height: 28, cells: [i] }] } }
      : {
          style: {
            preset: i % 5 === 1 ? 'note' : i % 5 === 2 ? 'text' : 'rect',
            fill: i % 5 === 2 ? 'none' : '#ffe27a',
            colour: '#1c2430',
            size: 14,
            bold: false,
            italic: false,
          },
        }),
  }))
  const edges = frames.flatMap(({ id }, i) =>
    i % 2 === 0 && i % across < across - 1
      ? [{ id: `e_${i}`, from: { id, side: 'auto' }, to: { id: `b_${i + 1}`, side: 'auto' }, label: '' }]
      : [],
  )
  const empty = JSON.parse(new TextDecoder().decode(board.empty('Many'))) as object
  return new TextEncoder().encode(JSON.stringify({ ...empty, frames, edges }))
}

/** A part of what React keeps of the page. */
interface Fiber {
  readonly tag: number
  readonly flags: number
  readonly type: unknown
  readonly child: Fiber | null
  readonly sibling: Fiber | null
  readonly alternate: Fiber | null
}
const isComponent = ({ tag }: Fiber): boolean => tag === 0 || tag === 11 || tag === 15
const nameOf = (type: unknown): string => {
  const one = type as { readonly name?: string; readonly type?: { readonly name?: string } }
  return one.name ?? one.type?.name ?? '?'
}
const drawn = new Map<string, number>()
/** React marks what it called in this commit. What it passed by has the same children as before. */
function count(fiber: Fiber): void {
  const old = fiber.alternate
  if (isComponent(fiber) && fiber !== old && (fiber.flags & 1) === 1)
    drawn.set(nameOf(fiber.type), (drawn.get(nameOf(fiber.type)) ?? 0) + 1)
  if (old !== null && old.child === fiber.child) return
  for (let child = fiber.child; child !== null; child = child.sibling) count(child)
}

let server: ViteDevServer, root: SmallElement, flush: (act: () => void) => void, host: MemoryBoard
beforeAll(async () => {
  Object.assign(globalThis, {
    __REACT_DEVTOOLS_GLOBAL_HOOK__: {
      supportsFiber: true,
      isDisabled: false,
      renderers: new Map(),
      checkDCE: () => undefined,
      inject: () => 1,
      onScheduleFiberRoot: () => undefined,
      onCommitFiberUnmount: () => undefined,
      onPostCommitFiberRoot: () => undefined,
      onCommitFiberRoot: (_: number, { current }: { readonly current: Fiber }) => count(current),
    },
  })
  root = smallPage()
  // With the React compiler, as in the app. For Node it would do nothing, and then every press draws everything.
  const preset = reactCompilerPreset(),
    inNode = { ...preset, rolldown: { ...preset.rolldown, applyToEnvironmentHook: () => true } }
  server = await createServer({
    configFile: false,
    root: fileURLToPath(new URL('../../', import.meta.url)),
    plugins: [react(), babel({ exclude: [/node_modules/], presets: [inNode] })],
    server: { middlewareMode: true, hmr: false, ws: false, watch: null },
    appType: 'custom',
    logLevel: 'error',
  })
  const { createElement } = await import('react'),
    { createRoot } = await import('react-dom/client'),
    { flushSync } = await import('react-dom')
  const { BoardEditor: Editor, MemoryBoard: Memory } = (await server.ssrLoadModule('@agent-whiteboard/react')) as {
    readonly BoardEditor: typeof BoardEditor
    readonly MemoryBoard: typeof MemoryBoard
  }
  const folder = new URL('../../../packages/engine/fonts/', import.meta.url),
    fonts = await loadFonts(async (file) => new Uint8Array(await readFile(new URL(file, folder))))
  host = new Memory(manyFrames())
  flush = flushSync
  flushSync(() => createRoot(root as unknown as Element).render(createElement(Editor, { host, fonts })))
  await settle()
}, 300_000)
afterAll(() => server?.close())
const settle = () => new Promise((done) => setTimeout(done, 20))

const elementOf = (id: string): SmallElement => {
  const found = root.all('[data-frame]').find((one) => one.getAttribute('data-frame') === id)
  if (found === undefined) throw new Error(`${id} is not drawn`)
  return found
}
const canvas = (): SmallElement => root.all('.ao-board-canvas')[0] ?? root
/** What React hears of the mouse. It listens at the root. */
function mouse(type: string, target: SmallElement, clientX: number, clientY: number, more: object = {}): void {
  const event = {
    type,
    target,
    clientX,
    clientY,
    pointerId: 1,
    pointerType: 'mouse',
    isPrimary: true,
    button: type === 'pointermove' ? -1 : 0,
    timeStamp: performance.now(),
    preventDefault: () => undefined,
    stopPropagation: () => undefined,
    ...more,
  }
  flush(() => {
    for (const phase of ['/capture', '']) for (const go of root.listeners.get(type + phase) ?? []) go(event)
  })
}
/** How often each component is drawn because of something, and how many changes that makes to the page. */
async function costOf(act: () => void) {
  await settle()
  drawn.clear()
  changes.count = 0
  act()
  await settle()
  return {
    frames: drawn.get('FrameFace') ?? 0,
    lines: drawn.get('PlacedLine') ?? 0,
    all: [...drawn.values()].reduce((sum, one) => sum + one, 0),
    changes: changes.count,
  }
}

test('all frames and lines are drawn once', () => {
  expect(root.all('[data-frame]')).toHaveLength(across * down)
  expect(root.all('[data-line]')).toHaveLength((across / 2) * down)
})
test('choosing a frame draws that one and the one that was chosen before', async () => {
  const first = await costOf(() => mouse('pointerdown', elementOf('b_21'), 300, 300))
  expect(elementOf('b_21').getAttribute('aria-pressed')).toBe('true')
  expect(first).toMatchObject({ frames: 1, lines: 0 })
  mouse('pointerup', canvas(), 300, 300)
  const next = await costOf(() => mouse('pointerdown', elementOf('b_43'), 400, 400))
  expect(next).toMatchObject({ frames: 2, lines: 0 })
  expect(next.all).toBeLessThan(200)
  expect(next.changes).toBeLessThan(700)
})
test('dragging draws what is dragged and its lines', async () => {
  mouse('pointermove', canvas(), 420, 420)
  const at = elementOf('b_43').closest('.ao-board-spot')?.style['transform']
  const cost = await costOf(() => mouse('pointermove', canvas(), 450, 450))
  expect(elementOf('b_43').closest('.ao-board-spot')?.style['transform']).not.toBe(at)
  expect(cost.frames).toBe(1)
  expect(cost.lines).toBeLessThanOrEqual(1)
  // A function in the editor that the React compiler cannot keep brings these back, such as one used before it is defined.
  expect([...drawn.keys()].filter((name) => ['Toolbar', 'Properties'].includes(name))).toEqual([])
  expect(cost.all).toBeLessThan(60)
  expect(cost.changes).toBeLessThan(60)
  mouse('pointerup', canvas(), 450, 450)
})
test('moving the board draws no frame and no line', async () => {
  mouse('pointerdown', canvas(), 10, 10, { button: 1 })
  mouse('pointermove', canvas(), 20, 20)
  const cost = await costOf(() => mouse('pointermove', canvas(), 23, 24))
  expect(cost).toMatchObject({ frames: 0, lines: 0 })
  expect(cost.changes).toBeLessThan(40)
  mouse('pointerup', canvas(), 23, 24)
})
test('a change draws the frame that it changes and what says its name', async () => {
  const cost = await costOf(() =>
    flush(() => {
      const failure = host.edit([{ edit: 'renameFrame', id: 'b_101', label: 'Another name' }])
      expect(failure).toBeUndefined()
    }),
  )
  expect(elementOf('b_101').getAttribute('aria-label')).toBe('Another name, note')
  // A line comes to it, and the frame at the other end tells where that goes.
  expect(cost).toMatchObject({ frames: 2, lines: 1 })
})
