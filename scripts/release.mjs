/**
 * Packs what a server needs to run into release/: all that is in Git, with the page built.
 *   node scripts/release.mjs v0.7.0
 * Then: pnpm install --prod && pnpm start
 */
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'

const run = (command, ...args) => execFileSync(command, args, { stdio: 'inherit' })
const [tag = ''] = process.argv.slice(2),
  packages = ['.', 'app', 'packages/engine', 'packages/react', 'packages/server']
for (const folder of packages) {
  const { version } = JSON.parse(readFileSync(`${folder}/package.json`, 'utf8'))
  if (`v${version}` !== tag) throw new Error(`${folder}/package.json is at ${version}, and the tag is ${tag}`)
}
const name = `agent-whiteboard-${tag.slice(1)}`,
  file = `${name}.tgz`
run('pnpm', 'build')
rmSync('release', { recursive: true, force: true })
mkdirSync(`release/${name}`, { recursive: true })
run('sh', '-c', `git archive HEAD | tar -x -C release/${name} && cp -R app/dist release/${name}/app/dist`)
run('tar', '-czf', `release/${file}`, '-C', 'release', name)
rmSync(`release/${name}`, { recursive: true })
const sum = createHash('sha256')
  .update(readFileSync(`release/${file}`))
  .digest('hex')
writeFileSync('release/SHA256SUMS', `${sum}  ${file}\n`)
