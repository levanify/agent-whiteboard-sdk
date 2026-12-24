import type { ReactNode } from 'react'
import { Icon, type IconName } from './icon.tsx'

interface Pressed {
  readonly says: string
  /** The whole name, for a word that stands on several buttons, such as "Delete Plans" on one that says "Delete". */
  readonly whole?: string
  readonly onPress: () => void
  readonly off?: boolean
  readonly icon?: IconName
  readonly on?: boolean
  readonly look?: 'quiet' | 'plain' | 'main' | 'danger'
}
export function Press({ says, whole, onPress, off, icon, on, look }: Pressed): ReactNode {
  return (
    <button
      type="button"
      className="ao-press"
      data-look={look ?? 'quiet'}
      disabled={off}
      aria-label={whole}
      aria-pressed={on}
      onClick={onPress}
    >
      {icon === undefined ? null : <Icon name={icon} />}
      {says}
    </button>
  )
}
export function IconPress({ says, onPress, off, icon, on }: Pressed & { readonly icon: IconName }): ReactNode {
  return (
    <button
      type="button"
      className="ao-press"
      title={says}
      aria-label={says}
      disabled={off}
      aria-pressed={on}
      onClick={onPress}
    >
      <Icon name={icon} />
    </button>
  )
}
export function BarGap(): ReactNode {
  return <span className="ao-bar-gap" role="separator" aria-orientation="vertical" />
}
