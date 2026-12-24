const named = 8
export const namesInShort = (all: readonly string[]): string =>
  `${all.slice(0, named).join(', ')}${all.length > named ? ` and ${all.length - named} more` : ''}`
