/** The database that is built in needs a hundred times the memory of one value, and a board can have 200 MB. */
const partSize = 2_000_000
export const cut = (bytes: Uint8Array): readonly Uint8Array[] =>
  Array.from({ length: Math.ceil(bytes.length / partSize) }, (_, at) =>
    bytes.subarray(at * partSize, (at + 1) * partSize),
  )
