import type { SentJob } from '../rules/looks.ts'

/** For tests: in the place of the process that draws. The frame to cut says what it does wrong. */
process.on('message', ({ number, job }: SentJob) => {
  const asked = job.kind === 'cut' ? job.frame : job.kind,
    say = (alt: string, of = number) => process.send?.({ number: of, value: { bytes: new Uint8Array([1]), alt } })
  switch (asked) {
    case 'hangs':
      for (;;);
    case 'ends':
      return process.exit(3)
    case 'is full': {
      const kept: string[][] = []
      for (;;) kept.push(Array.from({ length: 100_000 }, (_, i) => `${i} and ${kept.length}`))
    }
    case 'talks nonsense':
      return process.send?.('Hello')
    case 'gives another shape':
      return process.send?.({ number, value: { bytes: 'none', alt: 3 } })
    case 'refuses in its own way':
      return process.send?.({ number, refused: 'signed_out', message: 'Sign in at another place' })
    case 'answers another job':
      return say('of somebody else', number - 1)
    case 'says more later':
      say('first')
      return setTimeout(() => say('of somebody else', number + 1), 20)
    default:
      return say(JSON.stringify({ pid: process.pid, env: process.env, arguments: process.execArgv }))
  }
})
process.on('disconnect', () => process.exit())
