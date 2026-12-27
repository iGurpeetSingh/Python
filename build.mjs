import { build } from 'esbuild'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
const { outputFiles } = await build({
  entryPoints: ['web/main.js'],
  bundle: true,
  write: false,
  target: 'es2021',
  format: 'iife',
  minify: true,
  legalComments: 'inline',
})
const read = (file) => readFile('web/' + file, 'utf8')
let css = await read('style.css')
for (const [file, mime] of [
  ['barlow.woff', 'font/woff'],
  ['keyart.webp', 'image/webp'],
]) {
  const data = await readFile('web/assets/' + file)
  css = css.replaceAll('assets/' + file, 'data:' + mime + ';base64,' + data.toString('base64'))
}
const notes = await Promise.all(
  ['node_modules/three/LICENSE', 'node_modules/lucide/LICENSE', 'web/assets/Barlow-OFL.txt'].map((f) =>
    readFile(f, 'utf8'),
  ),
)
const page = (await read('index.html'))
  .replace('/* sheet */', () => css)
  .replace('/* code */', () => outputFiles[0].text.replace(/<\/script/gi, '<\\/script'))
  .replace('<!-- licenses -->', () => '<!--\n' + notes.join('\n') + '\n-->')
await mkdir('dist', { recursive: true })
await writeFile('dist/index.html', page)
console.log('Built dist/index.html · ' + Math.round(Buffer.byteLength(page) / 1024) + ' KiB')
