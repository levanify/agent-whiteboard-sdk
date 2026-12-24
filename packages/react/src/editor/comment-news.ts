import type { Comment } from './comments.tsx'

type Part = Comment | Comment['replies'][number]
export interface Reader {
  readonly me: string | undefined
  /** What they have seen. Undefined where nothing keeps that, and so nothing is new. */
  readonly seen: ReadonlySet<string> | undefined
}
export const isNewPart = ({ id, by }: Part, { me, seen }: Reader): boolean =>
  seen !== undefined && by !== me && !seen.has(id)
/** What of these discussions others wrote since this person last looked. */
export const newIn = (comments: readonly Comment[], reader: Reader): readonly string[] =>
  comments
    .flatMap((comment) => [comment, ...comment.replies])
    .filter((part) => isNewPart(part, reader))
    .map(({ id }) => id)
