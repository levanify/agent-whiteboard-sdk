import { type ChildProcess, fork } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { type Finding, type Imported, isRefusal, type OfficeWish, type Refusal, refuse } from '@agent-whiteboard/engine'
import type { Asked as FileAsked, FileMade } from './exports.ts'

export interface Area {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}
interface Asked<Board> {
  readonly board: Board
  readonly region?: Area | undefined
  readonly ids?: readonly string[] | undefined
}
type JobOn<Board> =
  | (Asked<Board> & { readonly kind: 'picture' /** The most pixels on the longer side. */; readonly size: number })
  | (Asked<Board> & { readonly kind: 'check' })
  | { readonly board: Board; readonly kind: 'cut'; readonly frame: string }
  | (Asked<Board> & FileAsked & { readonly kind: 'file'; readonly title: string })
/** To read a file of another program. It has no board. */
interface OfficeJob {
  readonly kind: 'office'
  readonly office: Uint8Array
  readonly wish: OfficeWish
}
/** With the board as it is saved. */
export type Job = JobOn<Uint8Array> | OfficeJob
/** The board is only fetched when it is the turn of the job, because many large ones can wait. */
type JobAsked = JobOn<() => Uint8Array | Refusal | Promise<Uint8Array | Refusal>> | OfficeJob
export interface Picture {
  readonly png: Uint8Array
  readonly about: {
    readonly region: Area
    readonly width: number
    readonly height: number
    readonly scale: number
    readonly warning?: string
  }
}
export interface Findings {
  readonly findings: readonly Finding[]
  readonly count: number
}
export interface OfficeRead extends Imported {
  readonly kind: 'pptx' | 'xlsx' | 'docx'
}
/** What shows of a cropped picture, and the words for people who cannot see it. */
export interface Cut {
  readonly bytes: Uint8Array
  readonly alt: string | undefined
}
type Good = Picture | Findings | FileMade | OfficeRead | Cut
export type Answer = Good | { readonly refused: string; readonly message: string }

const patience = 20_000,
  restAfter = 5 * 60_000,
  mostWaiting = 20,
  mostEach = 3

/** What a person or an agent can do when a job was too much. */
const advice: Readonly<Record<Job['kind'], string>> = {
  picture: 'Look at a smaller region of the board',
  check: 'A check always goes through the whole board. Look at parts of it with look_at_board instead',
  cut: 'Crop a copy in another program and put it in its place with replacePicture',
  file: 'Export some of the frames, and the rest in other files',
  office: 'Choose fewer slides or a smaller part of the file',
}

interface Waiting {
  readonly job: JobAsked
  readonly tell: (answer: Answer) => void
}
/**
 * Draws and checks boards in a second process, one at a time. People take
 * turns, however many jobs each of them has waiting. A very large board can take long and a broken
 * picture can crash the drawing library, and neither may hold up the people who are working.
 */
export class Looks {
  #process: ChildProcess | undefined
  #rest: NodeJS.Timeout | undefined
  #isClosed = false
  /** The jobs of each person. Whose turn it is comes first. */
  readonly #waiting = new Map<string, Waiting[]>()
  /** Whose job is being done. */
  #serving: string | undefined
  readonly #patience: number
  constructor(wait = patience) {
    this.#patience = wait
  }
  readonly picture = (person: string, job: Omit<Extract<JobAsked, { kind: 'picture' }>, 'kind'>) =>
    this.#ask<Picture>(person, { ...job, kind: 'picture' })
  readonly check = (person: string, job: Omit<Extract<JobAsked, { kind: 'check' }>, 'kind'>) =>
    this.#ask<Findings>(person, { ...job, kind: 'check' })
  readonly cut = (person: string, job: Omit<Extract<JobAsked, { kind: 'cut' }>, 'kind'>) =>
    this.#ask<Cut>(person, { ...job, kind: 'cut' })
  /** A file of the board to take away. */
  readonly file = (person: string, job: Omit<Extract<JobAsked, { kind: 'file' }>, 'kind'>) =>
    this.#ask<FileMade>(person, { ...job, kind: 'file' })
  /** What is in a Word, Excel or PowerPoint file, as frames. */
  readonly office = (person: string, job: Omit<OfficeJob, 'kind'>) =>
    this.#ask<OfficeRead>(person, { ...job, kind: 'office' })
  readonly close = (): void => {
    this.#isClosed = true
    this.#stop()
  }

  async #ask<Result extends Good>(person: string, job: JobAsked): Promise<Result | Refusal> {
    const own = this.#waiting.get(person) ?? [],
      all = [...this.#waiting.values()].reduce((sum, jobs) => sum + jobs.length, 0)
    if (own.length + (this.#serving === person ? 1 : 0) >= mostEach)
      return refuse(
        'too_many',
        `${mostEach} of your pictures, files and checks are still being made. Wait for them first`,
      )
    if (all >= mostWaiting)
      return refuse('too_many', 'Many people are waiting for pictures, files and checks. Ask again in a few seconds')
    const answer = await new Promise<Answer>((tell) => {
      this.#waiting.set(person, [...own, { job, tell }])
      if (this.#serving === undefined) void this.#serve()
    })
    return 'refused' in answer ? refuse(answer.refused, answer.message) : (answer as Result)
  }
  async #serve(): Promise<void> {
    for (;;) {
      const [turn] = this.#waiting
      if (turn === undefined) break
      const [person, [next, ...later]] = turn
      this.#waiting.set(person, later)
      this.#serving = person
      if (next !== undefined) next.tell(await this.#take(next.job))
      // Behind everybody else who is waiting, with what has come in meanwhile.
      const own = this.#waiting.get(person) ?? []
      this.#waiting.delete(person)
      if (own.length > 0) this.#waiting.set(person, own)
    }
    this.#serving = undefined
  }
  async #take(job: JobAsked): Promise<Answer> {
    if (job.kind === 'office') return this.#run(job)
    try {
      const board = await job.board()
      return isRefusal(board) ? { refused: board.refused, message: board.message } : this.#run({ ...job, board })
    } catch (error) {
      console.error('Could not open a board for a job:', error)
      return { refused: 'unsupported', message: `This went wrong on the server. ${advice[job.kind]}` }
    }
  }
  #run(job: Job): Promise<Answer> {
    if (this.#isClosed) return Promise.resolve({ refused: 'unsupported', message: 'The server is stopping' })
    clearTimeout(this.#rest)
    const worker = this.#process ?? this.#start()
    return new Promise((resolve) => {
      const finish = (answer: Answer, isWell: boolean) => {
        clearTimeout(timer)
        worker.off('message', answered).off('exit', broken)
        if (isWell) {
          this.#rest = setTimeout(this.#stop, restAfter)
          this.#rest.unref()
        } else this.#stop()
        resolve(answer)
      }
      const answered = (answer: Answer) => finish(answer, true)
      const tooLarge = (why: string) =>
        finish({ refused: 'too_large', message: `${why}, so it was stopped. ${advice[job.kind]}` }, false)
      // A process that has no memory left is ended by a signal. One that met something it cannot do ends by itself.
      const broken = (code?: number | null) =>
        code === null
          ? tooLarge('This needs more memory than there is for one job')
          : finish({ refused: 'unsupported', message: `This went wrong on the server. ${advice[job.kind]}` }, false)
      const late = () => tooLarge(`This took longer than ${this.#patience / 1000} seconds`)
      const timer = setTimeout(late, this.#patience)
      worker.once('message', answered).once('exit', broken)
      worker.send(job, (error) => {
        if (error !== null) broken()
      })
    })
  }
  /** The process gets no settings of the server, only what each job brings. */
  #start(): ChildProcess {
    const worker = fork(fileURLToPath(new URL('./look-process.ts', import.meta.url)), {
      env: {},
      execArgv: ['--max-old-space-size=1024'],
      serialization: 'advanced',
      stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
    })
    const gone = () => {
      if (this.#process === worker) this.#process = undefined
    }
    worker.once('exit', gone).on('error', gone)
    worker.unref()
    worker.channel?.unref()
    this.#process = worker
    return worker
  }
  readonly #stop = (): void => {
    clearTimeout(this.#rest)
    this.#process?.kill('SIGKILL')
    this.#process = undefined
  }
}
