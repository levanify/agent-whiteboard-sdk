import { Result, Schema } from 'effect'
import { StoredEdit } from '../kernel/changes/change.ts'
import { LocalCopy, type Waiting } from '../kernel/changes/local-copy.ts'
import type { SessionHost } from '../kernel/changes/local-session.ts'
import type { RawEdit } from '../kernel/define/edit.ts'
import { exactly, loosely } from '../kernel/define/exactly.ts'
import { ArtifactId, PersonId, RequestId, Revision } from '../kernel/define/ids.ts'
import { clash } from '../kernel/define/place.ts'
import { readAs } from '../kernel/define/read-as.ts'
import { frozen, isRefusal, refuse } from '../kernel/define/refusal.ts'
import { atLeast, roles } from '../kernel/define/role.ts'
import type { ArtifactType } from '../kernel/define/type.ts'
import type { Board, BoardReader } from '../model/frame.ts'
import { bytesOfText, strictUtf8, textOfBytes } from '../xml/encoding.ts'
import { readBoard, saveBoard } from './snapshot.ts'

const access = exactly({ artifact: ArtifactId, subject: PersonId, role: Schema.Literals(roles) })
export type BoardAccess = () =>
  | { readonly artifact: string; readonly subject: string; readonly role: string }
  | undefined
const limit = 256
const commands = Schema.Array(loosely({ edit: Schema.String }, Schema.Json)).check(
  Schema.isMinLength(1),
  Schema.isMaxLength(1000),
)
const request = exactly({
  changeId: RequestId,
  base: Revision,
  commands,
  edits: Schema.Array(StoredEdit).check(Schema.isMinLength(1), Schema.isMaxLength(1000)),
})
const checkpoint = exactly({
  version: Schema.Literal(1),
  artifact: ArtifactId,
  subject: PersonId,
  revision: Revision,
  snapshot: Schema.String,
  waiting: Schema.Array(request).check(Schema.isMaxLength(limit)),
})
const requestIds = Schema.Array(RequestId)
const denied = () => refuse('not_allowed', 'Use the current board editor account')
const invalid = () => refuse('invalid', 'Supply an intact private board checkpoint')
const stale = () => refuse('changed_since', 'Check the accepted revision and pending request IDs')
type Engine = ArtifactType<string, BoardReader, Board>

function parseCheckpoint(bytes: Uint8Array) {
  const text = strictUtf8(bytes)
  if (text === undefined) return invalid()
  try {
    const parsed = readAs(checkpoint, JSON.parse(text))
    return Result.isSuccess(parsed) ? parsed.success : invalid()
  } catch (error) {
    if (error instanceof SyntaxError) return invalid()
    throw error
  }
}

function signature(type: Engine, batch: typeof commands.Type) {
  const ordered = []
  for (const { edit, ...fields } of batch) {
    const definition = type.listed(edit)
    if (definition === undefined) return undefined
    const input = readAs(definition.input, fields)
    if (Result.isFailure(input)) return undefined
    ordered.push([edit, input.success])
  }
  return JSON.stringify(ordered)
}

function editor(host: SessionHost, grant: BoardAccess) {
  const current = readAs(access, grant())
  if (Result.isFailure(current) || !atLeast(current.success.role, 'editor') || host.guard !== undefined) return denied()
  return current.success
}

function recover<Edit extends RawEdit>(
  type: Engine,
  data: typeof checkpoint.Type,
  host: SessionHost,
  grant: BoardAccess,
) {
  const { artifact, subject } = data
  function allowed() {
    const current = editor(host, grant)
    return !isRefusal(current) && artifact === current.artifact && subject === current.subject
  }
  if (!allowed()) return denied()
  let snapshot = data.snapshot
  const bytes = bytesOfText(snapshot)
  const reader = readBoard(bytes)
  if (isRefusal(reader)) return invalid()
  if (reader.template !== undefined) return denied()
  const copy = new LocalCopy(type, bytes, data.revision)
  const requests = new Map<
    string,
    { readonly base: number; readonly commands: typeof commands.Type; readonly signature: string }
  >()
  for (const entry of data.waiting) {
    const { changeId, base, edits } = entry
    const key = signature(type, entry.commands)
    if (
      key === undefined ||
      requests.has(changeId) ||
      base > data.revision ||
      edits.length !== entry.commands.length ||
      edits.some((step, index) => step.edit !== entry.commands[index]?.edit)
    )
      return invalid()
    const attempt = copy.again(edits, changeId, '')
    if ('refusal' in attempt) return invalid()
    requests.set(changeId, { base, commands: entry.commands, signature: key })
  }
  function details(item: Waiting) {
    const entry = requests.get(item.changeId)
    if (entry === undefined) throw new Error('Missing pending board request')
    return entry
  }
  function receipt(item: Waiting) {
    return frozen({ changeId: item.changeId, base: details(item).base, edits: item.recorded.edits })
  }
  return Object.freeze({
    read: () => (allowed() ? readBoard(saveBoard(copy.reader)) : denied()),
    pending: () => (allowed() ? copy.waiting.map(receipt) : denied()),
    checkpoint() {
      if (!allowed()) return denied()
      const waiting = copy.waiting.map((item) => ({ ...receipt(item), commands: details(item).commands }))
      return bytesOfText(JSON.stringify({ version: 1, artifact, subject, revision: copy.revision, snapshot, waiting }))
    },
    edit(changeId: string, edits: readonly Edit[]) {
      if (!allowed()) return denied()
      const context = host.context()
      if (context.author !== subject) return denied()
      const batch = readAs(commands, edits)
      if (Result.isFailure(readAs(RequestId, changeId)) || Result.isFailure(batch)) return invalid()
      const key = signature(type, batch.success)
      if (key === undefined) return refuse('invalid', 'Use valid board commands')
      const previous = copy.waiting.find((item) => item.changeId === changeId)
      if (previous !== undefined) return details(previous).signature === key ? receipt(previous) : stale()
      if (requests.size >= limit) return refuse('too_large', 'Reconnect before queuing more board changes')
      const attempt = copy.edit(batch.success, context, changeId, '')
      if ('refusal' in attempt) return attempt.refusal
      const overlap = type.overlapIn(copy.reader)
      let base = attempt.base
      for (const item of copy.waiting) {
        if (item === attempt) break
        const earlier = details(item).base
        if (
          earlier < base &&
          attempt.recorded.touched.some((a) => item.recorded.touched.some((b) => clash(a, b, overlap)))
        )
          base = earlier
      }
      requests.set(changeId, { base, commands: batch.success, signature: key })
      return receipt(attempt)
    },
    reload(server: Uint8Array, revision: number, saved: readonly string[]) {
      if (!allowed()) return denied()
      const acknowledged = readAs(requestIds, saved)
      if (
        Result.isFailure(readAs(Revision, revision)) ||
        Result.isFailure(acknowledged) ||
        new Set(saved).size !== saved.length
      )
        return invalid()
      const reader = readBoard(server)
      if (isRefusal(reader)) return invalid()
      if (reader.template !== undefined) return denied()
      const next = textOfBytes(server)
      if (
        revision < copy.revision ||
        (revision === copy.revision && (next !== snapshot || saved.some((id) => requests.has(id))))
      )
        return stale()
      const lost = copy.reload(server, revision, new Set(saved))
      snapshot = next
      for (const id of saved) requests.delete(id)
      for (const item of lost) requests.delete(item.changeId)
      return lost
    },
  })
}

export function offline<Edit extends RawEdit>(
  type: Engine,
  bytes: Uint8Array,
  revision: number,
  host: SessionHost,
  grant: BoardAccess,
) {
  const current = editor(host, grant)
  if (isRefusal(current)) return current
  const parsed = readAs(Revision, revision)
  const snapshot = strictUtf8(bytes)
  if (Result.isFailure(parsed) || snapshot === undefined) return invalid()
  return recover<Edit>(
    type,
    {
      version: 1,
      artifact: current.artifact,
      subject: current.subject,
      revision: parsed.success,
      snapshot,
      waiting: [],
    },
    host,
    grant,
  )
}
export function resume<Edit extends RawEdit>(type: Engine, bytes: Uint8Array, host: SessionHost, grant: BoardAccess) {
  if (isRefusal(editor(host, grant))) return denied()
  const data = parseCheckpoint(bytes)
  return isRefusal(data) ? data : recover<Edit>(type, data, host, grant)
}
