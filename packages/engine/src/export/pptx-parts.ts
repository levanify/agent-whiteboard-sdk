import { escapeValue } from '../xml/write.ts'

/** The parts of a PowerPoint file that are the same for every board. */
const main = 'http://schemas.openxmlformats.org/drawingml/2006/main',
  relations = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships',
  presentation = 'http://schemas.openxmlformats.org/presentationml/2006/main'
export const spaces = Object.freeze({ 'xmlns:a': main, 'xmlns:r': relations, 'xmlns:p': presentation })
const named = `xmlns:a="${main}" xmlns:r="${relations}" xmlns:p="${presentation}"`
const head = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\r\n'
const type = 'application/vnd.openxmlformats-officedocument'

export interface Link {
  readonly id: string
  readonly kind: string
  readonly to: string
  /** An address on the web and not a part of the file. */
  readonly isOutside?: boolean
}
export const links = (list: readonly Link[]): string =>
  `${head}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${list
    .map(
      ({ id, kind, to, isOutside = false }) =>
        `<Relationship Id="${id}" Type="${relations}/${kind}" Target="${escapeValue(to)}"${isOutside ? ' TargetMode="External"' : ''}/>`,
    )
    .join('')}</Relationships>`

export function contentTypes(slides: number): string {
  const parts = [
    ['presentation.xml', 'presentation.main'],
    ['slideMasters/slideMaster1.xml', 'slideMaster'],
    ['slideLayouts/slideLayout1.xml', 'slideLayout'],
    ...Array.from({ length: slides }, (_, i) => [`slides/slide${i + 1}.xml`, 'slide']),
  ]
  const kinds = ['png', 'jpeg', 'gif', 'bmp'].map(
    (kind) => `<Default Extension="${kind}" ContentType="image/${kind}"/>`,
  )
  return `${head}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${kinds.join('')}${parts
    .map(([name, kind]) => `<Override PartName="/ppt/${name}" ContentType="${type}.presentationml.${kind}+xml"/>`)
    .join(
      '',
    )}<Override PartName="/ppt/theme/theme1.xml" ContentType="${type}.theme+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>`
}
export const root = `${head}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${relations}/officeDocument" Target="ppt/presentation.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`

/** The title is escaped already. */
export const core = (title: string): string =>
  `${head}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${title}</dc:title></cp:coreProperties>`

export const slideWidth = 12_192_000,
  slideHeight = 6_858_000
/** `larger` is how many times as large the slides are as usual. */
export const presentationXml = (slides: number, larger: number): string =>
  `${head}<p:presentation ${named}><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:sldIdLst>${Array.from(
    { length: slides },
    (_, i) => `<p:sldId id="${256 + i}" r:id="rId${i + 3}"/>`,
  ).join(
    '',
  )}</p:sldIdLst><p:sldSz cx="${Math.floor(slideWidth * larger)}" cy="${Math.floor(slideHeight * larger)}"/><p:notesSz cx="${slideHeight}" cy="${slideWidth}"/></p:presentation>`

const nothing =
  '<p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/></p:spTree>'
export const master = `${head}<p:sldMaster ${named}><p:cSld><p:bg><p:bgPr><a:solidFill><a:schemeClr val="bg1"/></a:solidFill><a:effectLst/></p:bgPr></p:bg>${nothing}</p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/><p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst></p:sldMaster>`
export const layout = `${head}<p:sldLayout ${named} type="blank"><p:cSld name="Blank">${nothing}</p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>`

const colours = {
  dk1: '192738',
  lt1: 'FFFFFF',
  dk2: '44566C',
  lt2: 'EEF2F7',
  accent1: '2F6FDE',
  accent2: '11734A',
  accent3: 'FFDD66',
  accent4: 'B42318',
  accent5: '7A5AF8',
  accent6: '8A5A00',
  hlink: '1F5EFF',
  folHlink: '7A5AF8',
}
const fonts = '<a:latin typeface="Arial"/><a:ea typeface=""/><a:cs typeface=""/>',
  fill = '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>'
const lines = [6350, 12700, 19050].map((w) => `<a:ln w="${w}">${fill}</a:ln>`).join('')
export const theme = `${head}<a:theme xmlns:a="${main}" name="Agent Whiteboard"><a:themeElements><a:clrScheme name="Agent Whiteboard">${Object.entries(
  colours,
)
  .map(([name, value]) => `<a:${name}><a:srgbClr val="${value}"/></a:${name}>`)
  .join(
    '',
  )}</a:clrScheme><a:fontScheme name="Arial"><a:majorFont>${fonts}</a:majorFont><a:minorFont>${fonts}</a:minorFont></a:fontScheme><a:fmtScheme name="Plain"><a:fillStyleLst>${fill.repeat(3)}</a:fillStyleLst><a:lnStyleLst>${lines}</a:lnStyleLst><a:effectStyleLst>${'<a:effectStyle><a:effectLst/></a:effectStyle>'.repeat(3)}</a:effectStyleLst><a:bgFillStyleLst>${fill.repeat(3)}</a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>`
