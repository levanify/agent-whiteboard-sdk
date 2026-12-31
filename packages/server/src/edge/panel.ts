import { readFileSync } from 'node:fs'
import { panelPage } from '@agent-kit/product/page'

/** The board beside a chat. `panel.js` runs in the browser, after the helpers that `@agent-kit/product` puts there. */
export const panel = panelPage(
  'agent-whiteboard',
  'Agent Whiteboard',
  readFileSync(new URL('../panel.js', import.meta.url), 'utf8'),
)
