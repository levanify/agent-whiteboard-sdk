import { isRefusal } from '@agent-whiteboard/engine'
import type { Action } from './action.ts'

/**
 * What Agent Kit reads in `_meta.kit`. Kit has no knowledge of its own about these tools:
 * https://github.com/levanify/agent-kit/blob/main/docs/product-contract.md
 */
export interface ForKit {
  /** On the action that lists what somebody worked on last. It names the input that takes words to look for. */
  readonly home?: string
}
export const kitTool = ({ kit, name, reads }: Action) =>
  kit === undefined
    ? {}
    : {
        _meta: {
          kit: {
            v: 1,
            actionVersion: 1,
            retry: reads ? 'read' : name === 'edit_board' ? 'key' : 'reconcile',
            ...(name === 'read_object' && { reference: ['board', 'object'] }),
            ...(kit.home && { home: { search: kit.home } }),
          },
        },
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
  return {
    _meta: {
      kit: {
        items: boards.slice(0, 30).map(({ id, title, updated }) => ({
          id,
          title,
          type: 'board',
          at: updated,
          open: { tool: 'read_board', arguments: { board: id } },
        })),
      },
    },
  }
}
