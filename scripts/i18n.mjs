import { readFileSync, writeFileSync, readdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { resolve, join } from 'node:path'
const require = createRequire(import.meta.url)
const ts = require('typescript')
const OpenCC = require('opencc-js')
const root = resolve(import.meta.dirname, '..')
const en = JSON.parse(readFileSync(join(root, 'src/shared/locales/en-US.json'), 'utf8'))
const keys = Object.keys(en)
const placeholders = (text) => [...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort().join('|')
for (const key of keys) {
  if (!en[key] || /[\u3400-\u9fff]/.test(en[key])) throw new Error(`Missing English translation: ${key}`)
  if (placeholders(key) !== placeholders(en[key])) throw new Error(`Translation parameters differ: ${key}`)
}
const convert = OpenCC.Converter({ from: 'cn', to: 'twp' })
const gb = (text) => text.replace(/\bcanceled\b/g, 'cancelled').replace(/\bCanceled\b/g, 'Cancelled')
  .replace(/\bcolor\b/g, 'colour').replace(/\bColor\b/g, 'Colour').replace(/\bbehavior\b/g, 'behaviour')
  .replace(/\borganize\b/g, 'organise').replace(/\borganizing\b/g, 'organising')
  .replace(/\bauthorized\b/g, 'authorised').replace(/\bunauthorized\b/g, 'unauthorised')
  .replace(/\bsummarize\b/g, 'summarise').replace(/\bSummarize\b/g, 'Summarise')
  .replace(/\bsummarized\b/g, 'summarised').replace(/\bminimized\b/g, 'minimised').replace(/\bcenter\b/g, 'centre')
  .replace(/\b([Aa])nalyze\b/g, '$1nalyse').replace(/\b([Aa])nalyzing\b/g, '$1nalysing')
  .replace(/\b([Ff])avorite\b/g, '$1avourite').replace(/\b([Ff])avorites\b/g, '$1avourites')
  .replace(/\b([Ff])lavor\b/g, '$1lavour').replace(/\b([Oo])rganizer\b/g, '$1rganiser')
const catalogues = {
  'zh-CN': Object.fromEntries(keys.map((key) => [key, key])),
  'zh-TW': Object.fromEntries(keys.map((key) => [key, convert(key)])),
  'en-US': en,
  'en-GB': Object.fromEntries(keys.map((key) => [key, gb(en[key])]))
}
const filename = join(root, 'src/shared/locales/catalogues.json')
const serialized = JSON.stringify(catalogues, null, 2) + '\n'
if (process.argv.includes('--check')) {
  if (readFileSync(filename, 'utf8') !== serialized) throw new Error('Language resources are out of date; run npm run i18n:build')
} else writeFileSync(filename, serialized)
const missing = []
function scan(directory) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const filename = join(directory, entry.name)
    if (entry.isDirectory()) { if (entry.name !== 'locales') scan(filename); continue }
    if (!/\.tsx?$/.test(filename)) continue
    const tree = ts.createSourceFile(filename, readFileSync(filename, 'utf8'), ts.ScriptTarget.Latest, true, filename.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
    function visit(node) {
      if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 't') {
        const argument = node.arguments[0]
        if (argument && ts.isStringLiteralLike(argument) && !Object.hasOwn(en, argument.text)) missing.push(`${filename}: ${argument.text}`)
      }
      if (ts.isJsxText(node) && /[\u3400-\u9fff]/.test(node.text)) missing.push(`${filename}: unlocalized JSX text: ${node.text.trim()}`)
      if (ts.isJsxAttribute(node) && node.initializer && ts.isStringLiteral(node.initializer) && /[\u3400-\u9fff]/.test(node.initializer.text) && !['value', 'id'].includes(node.name.getText(tree))) missing.push(`${filename}: unlocalized JSX attribute: ${node.initializer.text}`)
      ts.forEachChild(node, visit)
    }
    visit(tree)
  }
}
scan(join(root, 'src'))
if (missing.length) throw new Error(missing.join('\n'))
console.log(`Validated ${keys.length} messages in four languages, parameters, and JSX coverage.`)
