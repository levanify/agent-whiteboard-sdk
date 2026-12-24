import type { Refusal } from '@agent-whiteboard/engine'

const statuses: Readonly<Record<string, 403 | 404 | 409 | 413 | 429>> = {
  not_allowed: 403,
  not_there: 404,
  deleted: 404,
  changed_since: 409,
  locked: 409,
  too_large: 413,
  too_many: 429,
}
export const statusOf = ({ refused }: Refusal): 400 | 403 | 404 | 409 | 413 | 429 => statuses[refused] ?? 400
