import type { Files } from '@agent-kit/database/effect'
import { Layer } from 'effect'
import { Boards } from './boards.ts'
import { ChangeLog } from './change-log.ts'
import { Changes } from './changes.ts'
import { Crowd } from './crowd.ts'
import { OpenBoards } from './open-boards.ts'
import { Snapshots } from './snapshots.ts'
import { Turns } from './turns.ts'
import { UploadShelf } from './uploads.ts'

/** Boards and their changes, on a database and on whoever knows the people. Everything else builds on this. */
export const coreLayer = <E, R>(files: Layer.Layer<Files, E, R>, uploads = UploadShelf.layer) =>
  Changes.layer.pipe(
    Layer.provideMerge(Boards.layer),
    Layer.provideMerge(OpenBoards.layer),
    Layer.provideMerge(Layer.mergeAll(Snapshots.layer, ChangeLog.layer, Turns.layer, Crowd.layer, uploads)),
    Layer.provideMerge(files),
  )
