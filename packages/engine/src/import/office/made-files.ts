import { type ZipFile, zip } from '../../export/zip.ts'
import { bytesOfText } from '../../xml/encoding.ts'

/** Small Office files for tests, written here so that no file of anybody else is needed. */
const office = 'http://schemas.openxmlformats.org/',
  spaces = [
    ['a', `${office}drawingml/2006/main`],
    ['p', `${office}presentationml/2006/main`],
    ['w', `${office}wordprocessingml/2006/main`],
    ['c', `${office}drawingml/2006/chart`],
    ['r', `${office}officeDocument/2006/relationships`],
    ['wp', `${office}drawingml/2006/wordprocessingDrawing`],
    ['pic', `${office}drawingml/2006/picture`],
    ['mc', `${office}markup-compatibility/2006`],
    ['v', 'urn:schemas-microsoft-com:vml'],
    ['p14', 'http://schemas.microsoft.com/office/powerpoint/2010/main'],
  ]
    .map(([name, address]) => `xmlns:${name}="${address}"`)
    .join(' ')
export type Parts = Readonly<Record<string, string | Uint8Array>>
/** The parts that others point to: from, ID, last word of the type, target, and whether it is outside. */
export type Pointer = readonly [from: string, id: string, type: string, target: string, isOutside?: boolean]

export function packed(kind: 'ppt' | 'word' | 'xl', main: string, parts: Parts, pointers: readonly Pointer[]) {
  const types = {
    ppt: 'application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml',
    word: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml',
    xl: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml',
  }
  const byPart = Map.groupBy([['', 'rId1', 'officeDocument', main] satisfies Pointer, ...pointers], ([from]) => from),
    files: ZipFile[] = [
      {
        name: '[Content_Types].xml',
        bytes: bytesOfText(
          `<Types xmlns="${office}package/2006/content-types"><Override PartName="/${main}" ContentType="${types[kind]}"/></Types>`,
        ),
      },
    ]
  for (const [from, list] of byPart) {
    const cut = from.lastIndexOf('/') + 1
    files.push({
      name: `${from.slice(0, cut)}_rels/${from.slice(cut)}.rels`,
      bytes: bytesOfText(
        `<Relationships xmlns="${office}package/2006/relationships">${list
          .map(
            ([, id, type, target, isOutside]) =>
              `<Relationship Id="${id}" Type="${office}officeDocument/2006/relationships/${type}" Target="${isOutside ? target : `/${target}`}"${isOutside ? ' TargetMode="External"' : ''}/>`,
          )
          .join('')}</Relationships>`,
      ),
    })
  }
  for (const [name, content] of Object.entries(parts))
    files.push({ name, bytes: typeof content === 'string' ? bytesOfText(content) : content })
  return zip(files)
}

const root = (name: string, inside: string, about = '') => `<${name} ${spaces}${about}>${inside}</${name}>`
export interface MadeSlide {
  readonly shapes: string
  readonly notes?: string
  readonly isHidden?: boolean
  readonly more?: string
}
/** A presentation of 960 by 540, whose master has a blue bar, and whose layout says where a title goes. */
export function presentation(slides: readonly MadeSlide[], parts: Parts = {}, pointers: readonly Pointer[] = []) {
  const tree = (shapes: string, background = '') =>
      `<p:cSld>${background}<p:spTree><p:nvGrpSpPr/><p:grpSpPr/>${shapes}</p:spTree></p:cSld>`,
    main = 'ppt/presentation.xml',
    master = 'ppt/slideMasters/m.xml',
    layout = 'ppt/slideLayouts/l.xml'
  const own: Record<string, string> = {
      [main]: root(
        'p:presentation',
        `<p:sldIdLst>${slides.map((_, i) => `<p:sldId id="${256 + i}" r:id="s${i + 1}"/>`).join('')}</p:sldIdLst><p:sldSz cx="9144000" cy="5143500"/>`,
      ),
      'ppt/theme/t.xml': `<a:theme ${spaces}><a:themeElements><a:clrScheme name="x"><a:dk1><a:sysClr val="windowText" lastClr="111111"/></a:dk1><a:lt1><a:srgbClr val="FFFFFF"/></a:lt1><a:dk2><a:srgbClr val="222222"/></a:dk2><a:lt2><a:srgbClr val="EEEEEE"/></a:lt2><a:accent1><a:srgbClr val="4472C4"/></a:accent1></a:clrScheme><a:fontScheme name="x"><a:majorFont><a:latin typeface="Cambria"/></a:majorFont><a:minorFont><a:latin typeface="Calibri"/></a:minorFont></a:fontScheme></a:themeElements></a:theme>`,
      [master]: root(
        'p:sldMaster',
        `${tree(
          `${box(90, 'Bar', 0, 520, 960, 20, '<a:solidFill><a:schemeClr val="accent1"/></a:solidFill>')}<p:sp><p:nvSpPr><p:cNvPr id="91" name="T"/><p:cNvSpPr/><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr anchor="ctr"/><a:lstStyle/><a:p/></p:txBody></p:sp>`,
          '<p:bg><p:bgPr><a:solidFill><a:schemeClr val="bg2"/></a:solidFill></p:bgPr></p:bg>',
        )}<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1"/><p:txStyles><p:titleStyle><a:lvl1pPr algn="ctr"><a:defRPr sz="3000" b="1"><a:solidFill><a:schemeClr val="tx1"/></a:solidFill><a:latin typeface="+mj-lt"/></a:defRPr></a:lvl1pPr></p:titleStyle></p:txStyles>`,
      ),
      [layout]: root(
        'p:sldLayout',
        tree(
          `<p:sp><p:nvSpPr><p:cNvPr id="92" name="T"/><p:cNvSpPr/><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr><p:spPr><a:xfrm>${xy(40, 20, 880, 80)}</a:xfrm></p:spPr></p:sp>`,
        ),
      ),
    },
    links: Pointer[] = [
      [main, 'm', 'slideMaster', master],
      [master, 't', 'theme', 'ppt/theme/t.xml'],
      [layout, 'm', 'slideMaster', master],
    ]
  for (const [i, { shapes, notes, isHidden, more = '' }] of slides.entries()) {
    const name = `ppt/slides/s${i + 1}.xml`
    own[name] = root('p:sld', tree(shapes) + more, isHidden === true ? ' show="0"' : '')
    links.push([main, `s${i + 1}`, 'slide', name], [name, 'l', 'slideLayout', layout])
    if (notes === undefined) continue
    own[`ppt/notesSlides/n${i + 1}.xml`] = root(
      'p:notes',
      tree(
        `<p:sp><p:nvSpPr><p:cNvPr id="2" name="N"/><p:cNvSpPr/><p:nvPr><p:ph type="body"/></p:nvPr></p:nvSpPr><p:spPr/>${words(notes)}</p:sp>`,
      ),
    )
    links.push([name, 'n', 'notesSlide', `ppt/notesSlides/n${i + 1}.xml`])
  }
  return packed('ppt', main, { ...own, ...parts }, [...links, ...pointers])
}
const emu = (units: number): number => Math.round(units * 9_525)
export const xy = (x: number, y: number, width: number, height: number): string =>
  `<a:off x="${emu(x)}" y="${emu(y)}"/><a:ext cx="${emu(width)}" cy="${emu(height)}"/>`
export const words = (text: string, look = ''): string =>
  `<p:txBody><a:bodyPr/><a:lstStyle/>${text
    .split('\n')
    .map((line) => `<a:p><a:r><a:rPr ${look}/><a:t>${line}</a:t></a:r></a:p>`)
    .join('')}</p:txBody>`
export const box = (
  id: number,
  name: string,
  x: number,
  y: number,
  width: number,
  height: number,
  fill = '<a:solidFill><a:srgbClr val="FFDD66"/></a:solidFill>',
  { form = 'rect', body = '', about = '', line = '', handles = '' } = {},
): string =>
  `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${name}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm ${about}>${xy(x, y, width, height)}</a:xfrm><a:prstGeom prst="${form}"><a:avLst>${handles}</a:avLst></a:prstGeom>${fill}${line}</p:spPr>${body}</p:sp>`

/** A workbook with these sheets, each given as what is in its sheet data. */
export function workbook(
  sheets: Readonly<Record<string, string>>,
  {
    strings = [],
    more = '',
    hidden = '',
  }: { readonly strings?: readonly string[]; readonly more?: string; readonly hidden?: string } = {},
) {
  const main = 'xl/workbook.xml',
    x = `xmlns="${office}spreadsheetml/2006/main" ${spaces}`,
    names = Object.keys(sheets)
  return packed(
    'xl',
    main,
    {
      [main]: `<workbook ${x}><sheets>${names.map((name, i) => `<sheet name="${name}" sheetId="${i + 1}" r:id="s${i + 1}"${name === hidden ? ' state="hidden"' : ''}/>`).join('')}</sheets></workbook>`,
      'xl/sharedStrings.xml': `<sst ${x}>${strings.map((one) => `<si>${one}</si>`).join('')}</sst>`,
      // 0 plain, 1 a day, 2 money, 3 bold on yellow
      'xl/styles.xml': `<styleSheet ${x}><numFmts><numFmt numFmtId="164" formatCode="&quot;$&quot;#,##0.00"/></numFmts><fonts><font/><font><b/></font></fonts><fills><fill/><fill/><fill><patternFill patternType="solid"><fgColor rgb="FFFFEE00"/></patternFill></fill></fills><cellXfs><xf numFmtId="0"/><xf numFmtId="14"/><xf numFmtId="164"/><xf numFmtId="0" fontId="1" fillId="2"/></cellXfs></styleSheet>`,
      ...Object.fromEntries(
        Object.values(sheets).map((rows, i) => [
          `xl/worksheets/s${i + 1}.xml`,
          `<worksheet ${x}>${more}<sheetData>${rows}</sheetData></worksheet>`,
        ]),
      ),
    },
    [
      ...names.map((_, i): Pointer => [main, `s${i + 1}`, 'worksheet', `xl/worksheets/s${i + 1}.xml`]),
      [main, 'str', 'sharedStrings', 'xl/sharedStrings.xml'],
      [main, 'sty', 'styles', 'xl/styles.xml'],
    ],
  )
}

/** A Word document with this in its body. It knows the style Heading1 and a list with the number 1. */
export function wordDocument(body: string, parts: Parts = {}, pointers: readonly Pointer[] = []) {
  const main = 'word/document.xml'
  return packed(
    'word',
    main,
    {
      [main]: root('w:document', `<w:body>${body}</w:body>`),
      'word/styles.xml': root(
        'w:styles',
        '<w:docDefaults><w:rPrDefault><w:rPr><w:sz w:val="24"/></w:rPr></w:rPrDefault></w:docDefaults><w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:rPr><w:b/><w:sz w:val="36"/></w:rPr></w:style>',
      ),
      'word/numbering.xml': root(
        'w:numbering',
        '<w:abstractNum w:abstractNumId="7"><w:lvl w:ilvl="0"><w:numFmt w:val="bullet"/></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="7"/></w:num>',
      ),
      ...parts,
    },
    [[main, 'sty', 'styles', 'word/styles.xml'], [main, 'num', 'numbering', 'word/numbering.xml'], ...pointers],
  )
}
export const paragraph = (text: string, about = '', look = ''): string =>
  `<w:p><w:pPr>${about}</w:pPr><w:r><w:rPr>${look}</w:rPr><w:t>${text}</w:t></w:r></w:p>`
