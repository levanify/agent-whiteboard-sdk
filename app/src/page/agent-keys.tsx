import { phrase } from '@agent-whiteboard/react'
import type { ReactNode } from 'react'
import { CopyField, Dialog, Wrong } from './parts.tsx'
import { Resource, useResource } from './resource.ts'
import { ask, connecting } from './server.ts'

const mine = new Resource(() => ask('GET', '/api/connecting', connecting))
export function AgentKeys({ close }: { readonly close: () => void }): ReactNode {
  const { value, error } = useResource(mine)
  const { address, key, page } = value ?? { address: '', key: null, page: null }
  const command = `claude mcp add --transport http agent-whiteboard ${address}`
  return (
    <Dialog title={phrase('Agents')} close={close}>
      <p>{phrase('An agent that you connect can open the same boards as you. It cannot share or delete them.')}</p>
      <Wrong error={error} />
      {value === undefined ? null : (
        <div className="aw-form">
          <CopyField
            label="Claude Code"
            value={key === null ? command : `${command} --header "Authorization: Bearer ${key}"`}
          />
          <CopyField label={phrase('Address for other agents')} value={address} />
          {key === null ? (
            <p>{phrase('The agent then asks you to sign in and to choose what it may do.')}</p>
          ) : (
            <CopyField label={phrase('Key')} value={key} />
          )}
          {page === null ? null : (
            <a href={page} target="_blank" rel="noreferrer">
              {phrase('See and remove your agents')}
            </a>
          )}
        </div>
      )}
    </Dialog>
  )
}
