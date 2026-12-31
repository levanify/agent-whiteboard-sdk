# Do the schemas say the same with Effect as they did with Zod?

Evidence for the move of 1 January 2027, not product code. It needs `pnpm install` in this repository.

```bash
experiments/schema-comparison/run.sh [part of a name] [how many of each kind]
```

`old.mjs` loads every file of the last commit with Zod that has a schema, and writes down, for each schema at the top of a file or
inside a list or an object there, its JSON Schema (input and output) and its answer to generated samples: right ones, each field
missing, unknown fields, `__proto__`, each field with wrong values (null, NaN, very long, very deep), and values at and beyond each
limit. `new.mjs` asks the same of this tree. It fails if one sample is accepted now and was refused, or the other way round.
`OLD=<folder>` takes a copy of the old version that is already installed.

Known differences, all in schemas that no agent or page sees:

- `nothing` and the input of `list_templates` have no fields. They give an object back as it came, where Zod made an empty one.
- A field of an Excalidraw file that is `undefined` reads as `null`. JSON cannot say `undefined`.
- The JSON Schema of `offline.ts`, `excalidraw.ts` and two internal parts of the server is another one. Nothing prints it.
- The text about a broken `harfbuzz` file.

It does not look at schemas made inside a function, nor at texts that only a pattern of its own accepts, where no right sample was
found. `packages/server/src/schemas.test.ts` has 64,000 recorded samples of all edits and actions, and runs with every change.

`node experiments/schema-comparison/speed.mjs [the root of a tree]` measures opening a board and making 10,000 edits, in processor
time. The page forbids code made from text, so `node --disallow-code-generation-from-strings` is what a browser does.
