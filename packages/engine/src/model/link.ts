import { Result, Schema } from 'effect'
import { lastingText, record } from '../kernel/define/ids.ts'
import { readAs } from '../kernel/define/read-as.ts'
import { objectId } from './spatial-index.ts'

/**
 * Only these can be opened from a board. Any other scheme, such as javascript, could run in the page, and a name
 * before the host can make evil.example look like the site it names.
 */
export const webLink = lastingText(
  'WebLink',
  2048,
  /^(?:https?:\/\/[^\s/?#\\@]+(?:[/?#\\]\S*)?|mailto:[^\s@]+@[^\s@]+)$/i,
)
/** The link of a frame. A link card has its own address, as artwork. */
export const relink = record({
  kind: Schema.Literal('link'),
  id: objectId,
  before: Schema.NullOr(webLink),
  after: Schema.NullOr(webLink),
})

const longest = 2_000
/** Stored loosely, because browsers may come to write an address differently. Read it with webAddress before use. */
export const linkAddress = lastingText('LinkAddress', longest, /^https?:\/\/[!-~]+$/)

/** A web address a person may open, or nothing. The scheme can be left out, as in example.com/page. */
export function webAddress(typed: string): URL | undefined {
  const text = typed.trim(),
    isWhole = /^https?:\/\//i.test(text),
    full = isWhole ? text : `https://${text}`
  if (Result.isFailure(readAs(webLink, full)) || !URL.canParse(full)) return undefined
  const url = new URL(full)
  if (!isWhole && !/[^.]\.[^.]/.test(url.hostname)) return undefined
  return url.href.length <= longest ? url : undefined
}

export interface LiveEmbed {
  readonly service: string
  readonly source: string
}
interface Service {
  readonly name: string
  readonly hosts: readonly string[]
  /** Where its frames load from. The page allows frames from these and no others. */
  readonly origins: readonly string[]
  /** Builds the address from the IDs found in it. Nothing else of what was typed goes in. */
  readonly source: (url: URL) => string | undefined
}
const found = (text: string | null, shape: RegExp): string | undefined => shape.exec(text ?? '')?.[1]

const services: readonly Service[] = [
  {
    name: 'YouTube',
    hosts: ['youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtu.be'],
    origins: ['https://www.youtube-nocookie.com'],
    source: ({ hostname, pathname, searchParams }) => {
      const video =
        hostname === 'youtu.be'
          ? found(pathname, /^\/([\w-]{11})\/?$/)
          : pathname === '/watch'
            ? found(searchParams.get('v'), /^([\w-]{11})$/)
            : found(pathname, /^\/(?:shorts|live|embed)\/([\w-]{11})\/?$/)
      const start = found(searchParams.get('t') ?? searchParams.get('start'), /^(\d{1,6})s?$/)
      if (video === undefined) return undefined
      return `https://www.youtube-nocookie.com/embed/${video}${start === undefined ? '' : `?start=${start}`}`
    },
  },
  {
    name: 'Vimeo',
    hosts: ['vimeo.com', 'www.vimeo.com', 'player.vimeo.com'],
    origins: ['https://player.vimeo.com'],
    source: ({ hostname, pathname, searchParams }) => {
      const video = found(
          pathname,
          hostname === 'player.vimeo.com' ? /^\/video\/(\d{1,12})\/?$/ : /^\/(\d{1,12})(?:\/|$)/,
        ),
        secret =
          found(pathname, /^\/\d{1,12}\/([0-9a-f]{6,20})\/?$/) ?? found(searchParams.get('h'), /^([0-9a-f]{6,20})$/)
      if (video === undefined) return undefined
      return `https://player.vimeo.com/video/${video}${secret === undefined ? '' : `?h=${secret}`}`
    },
  },
  {
    name: 'Figma',
    hosts: ['figma.com', 'www.figma.com'],
    origins: ['https://www.figma.com', 'https://embed.figma.com'],
    source: ({ pathname, searchParams }) => {
      const kind = found(pathname, /^\/(file|design|proto|board|slides)\//),
        file = found(pathname, /^\/[a-z]+\/([A-Za-z0-9]{10,64})(?:\/|$)/),
        node = found(searchParams.get('node-id'), /^([\w:-]{1,40})$/)
      if (kind === undefined || file === undefined) return undefined
      const shown = `https://www.figma.com/${kind}/${file}${node === undefined ? '' : `?node-id=${node}`}`
      return `https://www.figma.com/embed?embed_host=share&url=${encodeURIComponent(shown)}`
    },
  },
  {
    name: 'Loom',
    hosts: ['loom.com', 'www.loom.com'],
    origins: ['https://www.loom.com'],
    source: ({ pathname }) => {
      const video = found(pathname, /^\/(?:share|embed)\/([0-9a-f]{32})\/?$/)
      return video === undefined ? undefined : `https://www.loom.com/embed/${video}`
    },
  },
  {
    name: 'Google Docs',
    hosts: ['docs.google.com'],
    origins: ['https://docs.google.com'],
    source: ({ pathname }) => {
      const kind = found(pathname, /^\/(document|spreadsheets|presentation)\//),
        file = found(pathname, /^\/[a-z]+(?:\/u\/\d{1,2})?\/d\/([\w-]{20,100})(?:\/|$)/)
      if (kind === undefined || file === undefined) return undefined
      return `https://docs.google.com/${kind}/d/${file}/${kind === 'presentation' ? 'embed' : 'preview'}`
    },
  },
]
export const embedOrigins: readonly string[] = services.flatMap((service) => service.origins)

/** How large a new card is. One that can show the page live has room for it. */
export const linkSize = (address: string) =>
  liveEmbed(address) === undefined ? { width: 320, height: 64 } : { width: 480, height: 324 }

/** The frame that shows this address live, for the few services that are allowed. */
export function liveEmbed(address: string): LiveEmbed | undefined {
  const url = webAddress(address)
  if (url === undefined || url.port !== '') return undefined
  const service = services.find(({ hosts }) => hosts.includes(url.hostname)),
    source = service?.source(url)
  return service === undefined || source === undefined ? undefined : { service: service.name, source }
}
