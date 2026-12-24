/** Board content travels inside the HTML of the clipboard, so other programs get the words and a board gets it all. */
const mark = 'data-agent-whiteboard'
const most = 40_000_000
const escaped = (text: string): string =>
  text.replace(/[&<>"]/g, (sign) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[sign] ?? sign)

export interface Copied {
  readonly html: string
  readonly text: string
}
export function packed(content: { readonly frames: readonly { readonly label: string }[] }): Copied {
  const words = content.frames.map((frame) => frame.label).filter((label) => label !== '')
  return {
    html: `<div ${mark}="${encodeURIComponent(JSON.stringify(content))}">${words
      .map((label) => `<p>${escaped(label).replaceAll('\n', '<br>')}</p>`)
      .join('')}</div>`,
    text: words.join('\n'),
  }
}
/** What a board put on the clipboard. Anybody can put anything there, so it still has to be checked. */
export function unpacked(html: string): unknown {
  if (html.length > most) return undefined
  const found = new RegExp(`${mark}="([^"]*)"`).exec(html)?.[1]
  if (found === undefined) return undefined
  try {
    return JSON.parse(decodeURIComponent(found)) as unknown
  } catch (error) {
    if (error instanceof SyntaxError || error instanceof URIError) return undefined
    throw error
  }
}

export interface Pasted extends Copied {
  readonly files: readonly File[]
}
export const pastedFrom = (data: DataTransfer): Pasted => ({
  html: data.getData('text/html'),
  text: data.getData('text/plain'),
  files: [...data.files],
})

/** For the menu, where there is no paste event. The browser may ask the person first. */
export async function readClipboard(): Promise<Pasted> {
  let html = '',
    text = ''
  const files: File[] = []
  for (const item of await navigator.clipboard.read())
    for (const type of item.types) {
      const blob = await item.getType(type)
      if (type === 'text/html') html = await blob.text()
      else if (type === 'text/plain') text = await blob.text()
      else if (type.startsWith('image/')) files.push(new File([blob], 'Picture', { type }))
    }
  return { html, text, files }
}
export async function writeClipboard({ html, text }: Copied): Promise<void> {
  const part = (type: string, content: string) => ({ [type]: new Blob([content], { type }) })
  await navigator.clipboard.write([new ClipboardItem({ ...part('text/html', html), ...part('text/plain', text) })])
}
