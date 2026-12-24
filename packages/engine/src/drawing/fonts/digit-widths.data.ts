type Widths = readonly [regular: number, bold: number, italic: number, boldItalic: number]
export const digitWidths: ReadonlyMap<string, Widths> = new Map([
  ['Liberation Sans', [0.55615234375, 0.55615234375, 0.55615234375, 0.55615234375]],
  ['Liberation Serif', [0.5, 0.5, 0.5, 0.5]],
  ['Liberation Mono', [0.60009765625, 0.60009765625, 0.60009765625, 0.60009765625]],
  ['Liberation Sans condensed', [0.4560546875, 0.4560546875, 0.4560546875, 0.4560546875]],
  ['Carlito', [0.5068359375, 0.5068359375, 0.5068359375, 0.5068359375]],
  ['Caladea', [0.554, 0.592, 0.528, 0.573]],
  ['DejaVu Sans', [0.63623046875, 0.69580078125, 0.63623046875, 0.69580078125]],
])
