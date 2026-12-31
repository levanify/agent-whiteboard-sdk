import { whiteboardApp } from './app.ts'

/** Every address of the server with its method. /mcp answers all of them. */
export function addressesOf(origin: string): readonly string[] {
  const { open = [], routes } = whiteboardApp(origin)
  return [
    ...new Set(
      [...open, ...routes].flatMap(({ methods, path }) =>
        path === '/mcp' ? [`ALL ${path}`] : methods.map((method) => `${method} ${path}`),
      ),
    ),
  ]
}
