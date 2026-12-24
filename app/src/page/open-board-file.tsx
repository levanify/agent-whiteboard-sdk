import { boardFileEnd } from '@agent-whiteboard/engine'
import { ChooseFiles, phrase } from '@agent-whiteboard/react'
import type { ReactNode } from 'react'
import { openBoardFile } from './files.ts'
import { useAction, Wrong } from './parts.tsx'

export function OpenBoardFile({
  organization,
  open,
}: {
  readonly organization: string | undefined
  readonly open: (board: string) => Promise<void>
}): ReactNode {
  const action = useAction()
  return (
    <>
      <ChooseFiles
        says={phrase('Board file to open')}
        shown={action.busy ? phrase('Opening') : phrase('Open a board file')}
        accept={`${boardFileEnd},.json`}
        off={action.busy}
        onFiles={([file]) => {
          if (file !== undefined)
            void action.run(async () =>
              open(await openBoardFile(file, organization === undefined ? {} : { organization })),
            )
        }}
      />
      <Wrong error={action.error} />
    </>
  )
}
