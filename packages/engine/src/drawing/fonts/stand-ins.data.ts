export const sameWidths: ReadonlyMap<string, string> = new Map([
  ['arial', 'Liberation Sans'], ['helvetica', 'Liberation Sans'], ['times new roman', 'Liberation Serif'], ['times', 'Liberation Serif'], ['courier new', 'Liberation Mono'], ['courier', 'Liberation Mono'],
  ['arial narrow', 'Liberation Sans condensed'], ['calibri', 'Carlito'], ['cambria', 'Caladea'],
])
export const similarLook: ReadonlyMap<string, string> = new Map([
  ['aptos', 'Liberation Sans'], ['aptos display', 'Liberation Sans'], ['aptos narrow', 'Carlito'], ['calibri light', 'Carlito'], ['candara', 'Carlito'], ['corbel', 'Carlito'],
  ['garamond', 'Liberation Serif'], ['georgia', 'Caladea'], ['book antiqua', 'Caladea'], ['palatino', 'Caladea'], ['palatino linotype', 'Caladea'], ['constantia', 'Caladea'], ['century schoolbook', 'Caladea'], ['times roman', 'Liberation Serif'], ['cambria math', 'Caladea'],
  ['consolas', 'Liberation Mono'], ['lucida console', 'Liberation Mono'], ['menlo', 'Liberation Mono'], ['monaco', 'Liberation Mono'],
  ['helvetica neue', 'Liberation Sans'], ['segoe ui', 'Liberation Sans'], ['tahoma', 'Liberation Sans'], ['verdana', 'DejaVu Sans'], ['univers', 'Liberation Sans'], ['franklin gothic book', 'Liberation Sans'], ['trebuchet ms', 'Liberation Sans'],
  ['univers condensed', 'Liberation Sans condensed'], ['univers 45 light', 'Liberation Sans'], ['symbol', 'DejaVu Sans'], ['mt extra', 'DejaVu Sans'], ['wingdings', 'DejaVu Sans'], ['wingdings 2', 'DejaVu Sans'], ['wingdings 3', 'DejaVu Sans'], ['webdings', 'DejaVu Sans'],
])
export const looksNarrow: RegExp = /narrow|condensed|\bcond\b|compressed/i
export const looksMono: RegExp = /mono|consol|courier|\bcode\b|typewriter|terminal/i
export const looksSerif: RegExp = /(^|[^s])serif(?!.*sans)|roman|times|garamond|georgia|palatino|bodoni|baskerville|caslon|century|minion|bookman|didot|cambria|mincho|song|simsun|ming|batang/i
