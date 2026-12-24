import { shapeKinds, templates, themes } from '@agent-whiteboard/engine'

const hues = ['red', 'orange', 'yellow', 'green', 'turquoise', 'blue', 'purple', 'pink', 'grey']
/**
 * English names that the code puts together or gets from the engine, and shows through `nameIn`. Each language has a
 * word for all of them.
 */
export const names: readonly string[] = [
  ...Object.values(shapeKinds).flatMap(({ says, group }) => [says, group]),
  ...Object.values(themes).map(({ name }) => name),
  ...templates.flatMap(({ title, says }) => [title, says]),
  ...hues.flatMap((hue) => [hue, `light ${hue}`, `dark ${hue}`]),
  ...['white', 'black'],
  // The parts of the list of keys, and the keys that are written out.
  ...['Tools', 'Edit', 'Arrange', 'Connect', 'View', 'Work'],
  ...['Ctrl', 'Shift', 'Alt', 'Esc', 'Escape', 'Tab', 'Enter', 'Delete', 'Backspace', 'Space'].map(
    (key) => `${key}@key`,
  ),
  // What fills a frame, and the sides of one.
  ...['table', 'chart', 'schedule', 'kanban', 'card'],
  ...['auto', 'left', 'right', 'top', 'bottom'],
  // Why replacing leaves something alone.
  ...['A formula is only written anew as a whole', 'Tags keep their names'],
  ...['It is the result of a formula', 'It is a number'],
]
