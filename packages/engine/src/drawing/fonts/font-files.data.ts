export interface FontFile {
  readonly family: string
  readonly bold: boolean
  readonly italic: boolean
  readonly file: string
  readonly squeeze?: number
}
export const fontFiles: readonly FontFile[] = [
  { family: 'Liberation Sans', bold: false, italic: false, file: 'LiberationSans-Regular.ttf' },
  { family: 'Liberation Sans', bold: true, italic: false, file: 'LiberationSans-Bold.ttf' },
  { family: 'Liberation Sans', bold: false, italic: true, file: 'LiberationSans-Italic.ttf' },
  { family: 'Liberation Sans', bold: true, italic: true, file: 'LiberationSans-BoldItalic.ttf' },
  { family: 'Liberation Serif', bold: false, italic: false, file: 'LiberationSerif-Regular.ttf' },
  { family: 'Liberation Serif', bold: true, italic: false, file: 'LiberationSerif-Bold.ttf' },
  { family: 'Liberation Serif', bold: false, italic: true, file: 'LiberationSerif-Italic.ttf' },
  { family: 'Liberation Serif', bold: true, italic: true, file: 'LiberationSerif-BoldItalic.ttf' },
  { family: 'Liberation Mono', bold: false, italic: false, file: 'LiberationMono-Regular.ttf' },
  { family: 'Liberation Mono', bold: true, italic: false, file: 'LiberationMono-Bold.ttf' },
  { family: 'Liberation Mono', bold: false, italic: true, file: 'LiberationMono-Italic.ttf' },
  { family: 'Liberation Mono', bold: true, italic: true, file: 'LiberationMono-BoldItalic.ttf' },
  {
    family: 'Liberation Sans condensed',
    bold: false,
    italic: false,
    file: 'LiberationSans-Regular.ttf',
    squeeze: 0.82,
  },
  { family: 'Liberation Sans condensed', bold: true, italic: false, file: 'LiberationSans-Bold.ttf', squeeze: 0.82 },
  { family: 'Liberation Sans condensed', bold: false, italic: true, file: 'LiberationSans-Italic.ttf', squeeze: 0.82 },
  {
    family: 'Liberation Sans condensed',
    bold: true,
    italic: true,
    file: 'LiberationSans-BoldItalic.ttf',
    squeeze: 0.82,
  },
  { family: 'Carlito', bold: false, italic: false, file: 'Carlito-Regular.ttf' },
  { family: 'Carlito', bold: true, italic: false, file: 'Carlito-Bold.ttf' },
  { family: 'Carlito', bold: false, italic: true, file: 'Carlito-Italic.ttf' },
  { family: 'Carlito', bold: true, italic: true, file: 'Carlito-BoldItalic.ttf' },
  { family: 'Caladea', bold: false, italic: false, file: 'Caladea-Regular.ttf' },
  { family: 'Caladea', bold: true, italic: false, file: 'Caladea-Bold.ttf' },
  { family: 'Caladea', bold: false, italic: true, file: 'Caladea-Italic.ttf' },
  { family: 'Caladea', bold: true, italic: true, file: 'Caladea-BoldItalic.ttf' },
  { family: 'DejaVu Sans', bold: false, italic: false, file: 'DejaVuSans.ttf' },
  { family: 'DejaVu Sans', bold: true, italic: false, file: 'DejaVuSans-Bold.ttf' },
]

export interface RareFontFile extends FontFile {
  readonly letters: RegExp
}
/**
 * Letters that the fonts above lack. Files and pictures are drawn with these, but nothing is measured with them, so
 * that lines break the same on every screen, which draws such letters with a font of the computer.
 */
export const rareFontFiles: readonly RareFontFile[] = [
  {
    ...{ family: 'Noto Emoji', bold: false, italic: false, file: 'NotoEmoji-Regular.ttf' },
    letters: /[\u{1f000}-\u{1faff}\u231a-\u27bf\u2b1b-\u2b55]|\ufe0f|\u20e3/u,
  },
  {
    ...{ family: 'Noto Sans SC', bold: false, italic: false, file: 'NotoSansSC-Common.otf' },
    letters: /[\u2e80-\u30ff\u31f0-\u31ff\u4e00-\u9fff\ufe30-\ufe4f\uff01-\uffef]/u,
  },
  {
    ...{ family: 'Noto Sans KR', bold: false, italic: false, file: 'NotoSansKR-Hangul.otf' },
    letters: /[\u1100-\u11ff\u3131-\u318e\ua960-\ua97c\uac00-\ud7fb]/u,
  },
  {
    ...{ family: 'Noto Sans Tamil', bold: false, italic: false, file: 'NotoSansTamil-Regular.ttf' },
    letters: /[\u0b80-\u0bff]/u,
  },
]
