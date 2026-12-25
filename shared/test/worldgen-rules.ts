import ts from 'typescript-js'
import { dirname, join, resolve } from 'node:path'

const ALLOWED_MATH = new Set(['sqrt', 'floor', 'abs', 'min', 'max', 'imul'])
/** Dependen del motor, del reloj, del idioma de la máquina o del azar. */
const FORBIDDEN_NAMES = new Set([
  'Date', 'Intl', 'performance', 'crypto', 'navigator', 'globalThis', 'window', 'self', 'global', 'process',
  'Bun', 'require', 'eval', 'Function', 'Reflect', 'WebAssembly', 'Temporal',
])

/** Devuelve lo que rompe el determinismo en un archivo de `worldgen/` (vacío = limpio). */
export function findViolations(file: string, source: string, folder: string, configFile: string): string[] {
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.ES2022, true, ts.ScriptKind.TS)
  const found: string[] = []
  const report = (node: ts.Node, why: string): void => {
    const { line } = tree.getLineAndCharacterOfPosition(node.getStart(tree))
    found.push(`${file}:${line + 1} ${why}`)
  }
  const checkImport = (node: ts.Node, specifier: ts.Expression | undefined): void => {
    if (specifier === undefined || !ts.isStringLiteralLike(specifier)) {
      report(node, 'import que no es un texto fijo')
      return
    }
    const target = specifier.text.startsWith('.') ? resolve(dirname(file), specifier.text) : null
    if (target === null || (target !== configFile && !target.startsWith(join(folder, '/')))) {
      report(node, `importa ${specifier.text}`)
    }
  }
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node)) checkImport(node, node.moduleSpecifier)
    else if (ts.isExportDeclaration(node) && node.moduleSpecifier) checkImport(node, node.moduleSpecifier)
    else if (ts.isImportTypeNode(node)) report(node, 'tipo importado en línea')
    else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
      checkImport(node, node.arguments[0])
    } else if (ts.isMetaProperty(node)) report(node, 'import.meta')
    else if (ts.isBinaryExpression(node) && (
      node.operatorToken.kind === ts.SyntaxKind.AsteriskAsteriskToken ||
      node.operatorToken.kind === ts.SyntaxKind.AsteriskAsteriskEqualsToken)) report(node, 'usa **')
    else if (ts.isIdentifier(node) && !isPropertyName(node)) {
      if (FORBIDDEN_NAMES.has(node.text)) report(node, `usa ${node.text}`)
      if (node.text === 'Math') {
        const parent = node.parent
        // Solo `Math.sqrt(...)` directo: ni alias, ni desestructurar, ni Math['sin'].
        const member = ts.isPropertyAccessExpression(parent) && parent.expression === node ? parent.name.text : null
        if (member === null || !ALLOWED_MATH.has(member)) report(node, `usa Math.${member ?? '?'}`)
      }
    } else if (ts.isPropertyAccessExpression(node) && /^(toLocale|localeCompare$)/.test(node.name.text)) {
      report(node, `usa ${node.name.text}`)
    }
    ts.forEachChild(node, visit)
  }
  visit(tree)
  return found
}

function isPropertyName(node: ts.Identifier): boolean {
  const { parent } = node
  return (ts.isPropertyAccessExpression(parent) && parent.name === node) ||
    (ts.isPropertyAssignment(parent) && parent.name === node) ||
    (ts.isPropertySignature(parent) && parent.name === node)
}
