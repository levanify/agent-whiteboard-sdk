import type { KitItem, KitTool } from '@agent-kit/product'
import { isRefusal } from '@agent-whiteboard/engine'
import type { Action } from './action.ts'
import { panel } from './panel.ts'

/** What Agent Kit reads in `_meta.kit`. Kit has no knowledge of its own about these tools. */
export function kitTool({ kit: said, reads, opensPanel, onlyPanel }: Action) {
  if (said === undefined) return {}
  const kit: KitTool = { v: 1, actionVersion: 1, retry: reads ? 'read' : 'reconcile', ...said }
  const ui = { ...(opensPanel && { resourceUri: panel.resource.uri }), ...(onlyPanel && { visibility: ['app'] }) }
  return { _meta: { kit, ...((opensPanel || onlyPanel) && { ui }) } }
}

/** Refusals that are about the request. Any other can mean that somebody lost their access. */
const aboutTheRequest = new Set<string>(['invalid', 'too_large', 'no_change', 'changed_since'])
interface Listed {
  readonly id: string
  readonly title: string
  readonly updated: string
}
export function kitResult({ kit }: Action, result: object) {
  if (kit === undefined) return {}
  if (isRefusal(result)) return aboutTheRequest.has(result.refused) ? { _meta: { kit: { refused: 'request' } } } : {}
  if (kit.home === undefined) return {}
  const { boards } = result as { readonly boards: readonly Listed[] }
  const items = boards.slice(0, 30).map(
    ({ id, title, updated }): KitItem => ({
      ...{ id, title, type: 'board', at: updated },
      open: { tool: 'read_board', arguments: { board: id } },
    }),
  )
  return { _meta: { kit: { items } } }
}
