import { begin, update } from '../work-model.ts'
import { useModel } from './use-model.ts'

/** Whether work goes on, and what starts it. The work says itself what went wrong. */
export function useWork(): readonly [isBusy: boolean, start: (work: () => Promise<unknown>) => void] {
  const [{ isBusy }, change] = useModel(begin, update)
  const start = (asked: () => Promise<unknown>) => {
    for (const { work } of change({ _tag: 'Asked', work: asked })) void work().finally(() => change({ _tag: 'Ended' }))
  }
  return [isBusy, start]
}
