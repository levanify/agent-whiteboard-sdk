import type { FontBook } from '@agent-whiteboard/engine'
import { BoardEditor, Press, phrase } from '@agent-whiteboard/react'
import { type ReactNode, useState } from 'react'
import { openDialog, useAction, Wrong, when } from './parts.tsx'
import { Resource, useResource } from './resource.ts'
import { ask, type Changed, changed, history, type Moment, made, nothing, versions } from './server.ts'
import { Timeline } from './timeline.tsx'
import { Versions, type Wanted } from './versions.ts'

const everyone = ''
/** The board as it was at any moment, who changed it, and what is different between two moments. */
export function History({
  board,
  title,
  latest,
  me,
  isEditor,
  fonts,
  close,
  restored,
}: {
  readonly board: string
  readonly title: string
  readonly latest: number
  readonly me: string
  readonly isEditor: boolean
  readonly fonts: FontBook
  readonly close: () => void
  /** The board is as it was, by this one change. */
  readonly restored: (change: Changed, says: string) => void
}): ReactNode {
  const path = `/api/boards/${board}`
  const [past] = useState(() => new Versions(path, title, latest)),
    [about] = useState(() => new Resource(() => ask('GET', `${path}/versions`, versions)))
  const [author, setAuthor] = useState(everyone),
    [wanted, setWanted] = useState<Wanted>({ at: latest })
  const [pages, setPages] = useState(() => new Resource(() => ask('GET', `${path}/history`, history)))
  const [older, setOlder] = useState<readonly Moment[]>([]),
    [isEnd, setEnd] = useState(false)
  const { value: seen, error } = useResource(past.seen),
    { value: known } = useResource(about),
    { value: first, error: noList } = useResource(pages)
  const action = useAction()

  const moments = [...(first?.changes ?? []), ...older],
    last = moments.at(-1),
    chosen = moments.find((moment) => moment.revision === wanted.at),
    isTakenBack = moments.some((moment) => chosen !== undefined && moment.undoes.includes(chosen.id))
  const names = new Map(known?.versions.map((version) => [version.revision, version.name]))
  const called = (revision: number): string => {
    const at = moments.find((moment) => moment.revision === revision)?.at
    return (
      names.get(revision) ??
      (revision === latest
        ? phrase('the newest version')
        : revision === 0
          ? phrase('the start')
          : at === undefined
            ? ''
            : when(at))
    )
  }
  const show = (next: Wanted) => {
    setWanted(next)
    void past.show(next)
  }
  const query = (who: string, before?: number): string => {
    const asked = new URLSearchParams()
    const one = known?.authors[Number(who)]
    if (who !== everyone && one !== undefined) {
      asked.set('by', one.by)
      asked.set('byName', one.byName)
    }
    if (before !== undefined) asked.set('before', String(before))
    return `${path}/history?${asked}`
  }
  const filter = (who: string) => {
    setAuthor(who)
    setOlder([])
    setEnd(false)
    setPages(new Resource(() => ask('GET', query(who), history)))
  }
  const keepName = (name: string) => {
    if (name === (names.get(wanted.at) ?? '')) return
    void action.run(async () => {
      await ask('PUT', `${path}/versions/${wanted.at}`, nothing, { name })
      await about.refresh()
    })
  }
  const isShown = seen?.at === wanted.at && seen.with === wanted.with
  return (
    <dialog
      ref={openDialog}
      className="ao aw-history"
      aria-label={phrase('History of {title}', { title })}
      onClose={close}
    >
      <header className="aw-row aw-bar">
        <Press icon="left" says={phrase('Back to the board')} onPress={close} />
        <span role="status">
          {!isShown
            ? phrase('Opening')
            : seen.found === undefined
              ? phrase('As it was at {at}', { at: called(wanted.at) })
              : phrase('What changed from {min} to {max}', {
                  min: called(Math.min(wanted.at, wanted.with ?? 0)),
                  max: called(Math.max(wanted.at, wanted.with ?? 0)),
                })}
        </span>
        <span className="ao-spread" />
        {chosen !== undefined && chosen.by === me && !isTakenBack && isEditor ? (
          <Press
            icon="undo"
            says={phrase('Undo only this change')}
            off={action.busy}
            onPress={() =>
              void action.run(async () => {
                const asked = { undoes: chosen.id, connection: 'history', changeId: crypto.randomUUID() }
                restored(
                  (await ask('POST', `${path}/undo`, changed, asked)).change,
                  phrase('“{says}” is undone', { says: chosen.says }),
                )
              })
            }
          />
        ) : null}
        <Press
          icon="duplicate"
          says={phrase('New board from this')}
          off={action.busy}
          onPress={() =>
            void action.run(async () => {
              const asked = { title: `${title} (${called(wanted.at)})`.slice(0, 200), revision: wanted.at }
              location.hash = (await ask('POST', `${path}/duplicate`, made, asked)).id
            })
          }
        />
        {isEditor ? (
          <Press
            icon="history"
            look="main"
            says={phrase('Restore this version')}
            off={action.busy || wanted.at === latest}
            onPress={() =>
              void action.run(async () => {
                const asked = { revision: wanted.at, changeId: crypto.randomUUID() }
                const { change } = await ask('POST', `${path}/restore`, changed, asked)
                restored(change, phrase('The board is as it was at {at}', { at: called(wanted.at) }))
              })
            }
          />
        ) : null}
      </header>
      <Wrong error={action.error ?? error ?? noList} />
      <div className="aw-past">
        {seen === undefined ? (
          <div className="ao-spread" />
        ) : (
          <BoardEditor host={seen.board} fonts={fonts} {...(seen.found === undefined ? {} : { marks: seen.found })} />
        )}
        <aside className="ao-panel" aria-label={phrase('Versions')}>
          <div className="ao-panel-part">
            {isEditor ? (
              <label className="ao-field">
                {phrase('Name of this version')}
                <input
                  key={`${wanted.at} ${known === undefined}`}
                  className="ao-input"
                  placeholder={phrase('None')}
                  maxLength={120}
                  defaultValue={names.get(wanted.at)}
                  onBlur={(event) => keepName(event.currentTarget.value.trim())}
                  onKeyDown={(event) => {
                    if (event.nativeEvent.isComposing) return
                    if (event.key === 'Enter') keepName(event.currentTarget.value.trim())
                  }}
                />
              </label>
            ) : null}
            <label className="ao-field">
              {phrase('Compare with')}
              <select
                className="ao-input"
                value={wanted.with ?? ''}
                onChange={({ currentTarget: { value } }) =>
                  show({ at: wanted.at, with: value === '' ? undefined : Number(value) })
                }
              >
                <option value="">{phrase('Nothing')}</option>
                {wanted.at > 0 ? <option value={wanted.at - 1}>{phrase('The change before')}</option> : null}
                {wanted.at === latest ? null : <option value={latest}>{phrase('The newest version')}</option>}
                {known?.versions
                  .filter(({ revision }) => revision !== wanted.at)
                  .map(({ revision, name }) => (
                    <option key={revision} value={revision}>
                      {name}
                    </option>
                  ))}
                {moments
                  .filter(
                    ({ revision }) => ![wanted.at, wanted.at - 1, latest].includes(revision) && !names.has(revision),
                  )
                  .map(({ revision, says, at }) => (
                    <option key={revision} value={revision}>
                      {when(at)}: {says}
                    </option>
                  ))}
              </select>
            </label>
          </div>
          {isShown && seen.found !== undefined ? (
            <section className="aw-found-list" aria-label={phrase('What changed')}>
              {seen.found.length === 0 ? <p className="ao-empty">{phrase('Nothing is different')}</p> : null}
              <ul>
                {seen.found.slice(0, mostListed).map(({ id, kind, says }, index) => (
                  <li key={index} data-kind={kind}>
                    {id === undefined || kind === 'removed' || id.startsWith('m_') ? (
                      <span>{says}</span>
                    ) : (
                      <button type="button" onClick={() => seen.board.goTo(id)}>
                        {says}
                      </button>
                    )}
                  </li>
                ))}
              </ul>
              {seen.found.length > mostListed ? (
                <p className="ao-quiet">{phrase('and {count} more', { count: seen.found.length - mostListed })}</p>
              ) : null}
            </section>
          ) : null}
          <label className="ao-panel-part ao-field">
            {phrase('Changes by')}
            <select className="ao-input" value={author} onChange={(event) => filter(event.currentTarget.value)}>
              <option value={everyone}>{phrase('Everyone')}</option>
              {known?.authors.map(({ byName, isAgent, changes }, index) => (
                <option key={index} value={index}>
                  {isAgent
                    ? phrase('{byName} (agent), {changes}', { byName, changes })
                    : phrase('{byName}, {changes}', { byName, changes })}
                </option>
              ))}
            </select>
          </label>
          <div className="aw-timeline">
            {first !== undefined && moments.length === 0 ? (
              <p className="ao-empty">{phrase('Nothing has changed yet')}</p>
            ) : null}
            <Timeline
              moments={moments}
              names={names}
              at={wanted.at}
              other={wanted.with}
              choose={(at) => show({ at, with: wanted.with === at ? undefined : wanted.with })}
            />
            {last === undefined || last.revision === 1 || isEnd ? (
              <Press
                says={phrase('The start: an empty board, or a copy')}
                on={wanted.at === 0}
                onPress={() => show({ at: 0 })}
              />
            ) : (
              <Press
                says={phrase('Show older')}
                off={action.busy}
                onPress={() =>
                  void action.run(async () => {
                    const more = await ask('GET', query(author, last.revision), history)
                    setOlder([...older, ...more.changes])
                    setEnd(more.changes.length === 0)
                  })
                }
              />
            )}
          </div>
        </aside>
      </div>
    </dialog>
  )
}
const mostListed = 200
