import { roles } from '@agent-whiteboard/engine'
import { Press, perLanguage, phrase } from '@agent-whiteboard/react'
import { type ReactNode, useState } from 'react'
import { CopyField, Dialog, day, Form, useAction, Wrong } from './parts.tsx'
import { Resource, useResource } from './resource.ts'
import { ask, invited, members, nothing } from './server.ts'

const may = perLanguage(() => ({
  viewer: phrase('can look'),
  commenter: phrase('can comment'),
  editor: phrase('can edit'),
  owner: phrase('owns it'),
}))
export function Sharing({
  board,
  me,
  isOwner,
  close,
}: {
  readonly board: string
  readonly me: string
  readonly isOwner: boolean
  readonly close: () => void
}): ReactNode {
  const path = `/api/boards/${board}/members`
  const [people] = useState(() => new Resource(() => ask('GET', path, members)))
  const { value, error } = useResource(people)
  const [invite, setInvite] = useState<string>()
  const action = useAction()
  const give = (email: unknown, role: unknown) =>
    action.run(async () => {
      setInvite((await ask('POST', path, invited, { email, role })).invite)
      await people.refresh()
    })
  return (
    <Dialog title={phrase('Share')} close={close}>
      {isOwner ? (
        <Form
          onSend={(fields, form) => {
            void give(fields.get('email'), fields.get('role')).then(() => form.reset())
          }}
        >
          <span className="aw-row">
            <input
              name="email"
              type="email"
              className="ao-input aw-title"
              required
              aria-label={phrase('Email address')}
              placeholder={phrase('Email address')}
            />
            <select name="role" className="ao-input" aria-label={phrase('Access')} defaultValue="editor">
              {roles.map((role) => (
                <option key={role} value={role}>
                  {may[role]}
                </option>
              ))}
            </select>
            <button type="submit" className="ao-press" data-look="main" disabled={action.busy}>
              {phrase('Share')}
            </button>
          </span>
        </Form>
      ) : null}
      {invite === undefined ? null : (
        <CopyField
          label={phrase('They have no account yet. Send them this link, which works for 14 days')}
          value={invite}
        />
      )}
      <Wrong error={action.error ?? error} />
      <ul className="aw-boards">
        {value?.members.map(({ id, name, email, role }) => (
          <li key={id}>
            <span>
              <b>{id === me ? phrase('{name} (you)', { name }) : name}</b>
              <span>{email}</span>
            </span>
            {isOwner && id !== me ? (
              <select
                className="ao-input"
                aria-label={phrase('Access of {name}', { name })}
                value={role}
                onChange={(event) => void give(email, event.currentTarget.value)}
              >
                {roles.map((one) => (
                  <option key={one} value={one}>
                    {may[one]}
                  </option>
                ))}
              </select>
            ) : (
              <span className="ao-quiet">{may[role]}</span>
            )}
            {isOwner && id !== me ? (
              <Press
                says={phrase('Remove')}
                whole={phrase('Remove {name}', { name })}
                onPress={() =>
                  void action.run(async () => {
                    await ask('DELETE', `${path}/${id}`, nothing)
                    await people.refresh()
                  })
                }
              />
            ) : null}
          </li>
        ))}
        {value?.invites.map(({ email, role, expires }) => (
          <li key={email}>
            <span>
              <b>{email}</b>
              <span>{phrase('Invited. The link works until {expires}', { expires: day(expires) })}</span>
            </span>
            <span className="ao-quiet">{may[role]}</span>
            <Press
              says={phrase('Take back')}
              whole={phrase('Take back the invitation of {email}', { email })}
              onPress={() =>
                void action.run(async () => {
                  await ask('DELETE', `/api/boards/${board}/invites`, nothing, { email })
                  setInvite(undefined)
                  await people.refresh()
                })
              }
            />
          </li>
        ))}
      </ul>
    </Dialog>
  )
}
