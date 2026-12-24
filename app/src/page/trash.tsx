import { Press, phrase } from '@agent-whiteboard/react'
import { type ReactNode, useState } from 'react'
import type { Change } from './board-card.tsx'
import { Dialog, when } from './parts.tsx'
import type { Boards } from './server.ts'

export function Trash({ boards, change }: { readonly boards: Boards['deleted']; readonly change: Change }): ReactNode {
  const [isOpen, open] = useState(false),
    [doomed, doom] = useState<(typeof boards)[number]>()
  const cancel = () => doom(undefined)
  return (
    <section>
      <Press
        icon="bin"
        says={isOpen ? phrase('Hide trash') : phrase('Trash ({boards})', { boards: boards.length })}
        onPress={() => open(!isOpen)}
      />
      {isOpen ? (
        <ul className="aw-boards">
          {boards.map((board) => (
            <li key={board.id}>
              <span>
                <b>{board.title}</b>
                <span>{phrase('Deleted {deleted}', { deleted: when(board.deleted) })}</span>
              </span>
              <Press
                says={phrase('Bring back')}
                whole={phrase('Bring back {title}', { title: board.title })}
                onPress={() => void change('POST', `/api/boards/${board.id}/bring-back`)}
              />
              <Press
                says={phrase('Delete forever')}
                whole={phrase('Delete {title} forever', { title: board.title })}
                onPress={() => doom(board)}
              />
            </li>
          ))}
        </ul>
      ) : null}
      {doomed === undefined ? null : (
        <Dialog title={phrase('Delete “{title}” forever?', { title: doomed.title })} close={cancel}>
          <p>
            {phrase(
              'The board goes away for everybody who had it, with its comments, its versions and its history. Nobody can bring it back.',
            )}
          </p>
          <div className="ao-question-buttons">
            <Press look="plain" says={phrase('Keep it in the trash')} onPress={cancel} />
            <Press
              look="danger"
              says={phrase('Delete forever')}
              onPress={() => {
                cancel()
                void change('DELETE', `/api/trash/${doomed.id}`)
              }}
            />
          </div>
        </Dialog>
      )}
    </section>
  )
}
