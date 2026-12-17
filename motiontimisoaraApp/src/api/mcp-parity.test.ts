import { readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import ts from 'typescript'
import { expect, test } from 'vitest'

type Entry = { tools?: string[]; excluded?: string }
type Registry = {
  files: string[]
  toolsWithoutSiteFunction: Record<string, string>
  entries: Record<string, Entry>
}

const apiDir = resolve(process.cwd(), 'src/api')
const mcpDir = resolve(process.cwd(), '../supabase/functions/mcp')
const registry = JSON.parse(readFileSync(resolve(mcpDir, 'parity.json'), 'utf8')) as Registry

function isExported(node: ts.Node): boolean {
  return (
    ts.canHaveModifiers(node) &&
    (ts.getModifiers(node) ?? []).some((m) => m.kind === ts.SyntaxKind.ExportKeyword)
  )
}

function exportedFunctions(file: string): string[] {
  const source = ts.createSourceFile(
    file,
    readFileSync(resolve(apiDir, file), 'utf8'),
    ts.ScriptTarget.Latest,
    true,
  )
  const names: string[] = []
  for (const statement of source.statements) {
    if (ts.isFunctionDeclaration(statement) && isExported(statement) && statement.name) {
      names.push(statement.name.text)
    } else if (ts.isVariableStatement(statement) && isExported(statement)) {
      for (const declaration of statement.declarationList.declarations) {
        const init = declaration.initializer
        if (init && (ts.isArrowFunction(init) || ts.isFunctionExpression(init))) {
          names.push(declaration.name.getText(source))
        }
      }
    } else if (
      ts.isExportDeclaration(statement) &&
      !statement.isTypeOnly &&
      statement.exportClause &&
      ts.isNamedExports(statement.exportClause)
    ) {
      for (const element of statement.exportClause.elements) {
        if (!element.isTypeOnly) names.push(element.name.text)
      }
    }
  }
  return names
}

function registeredTools(): string[] {
  const toolsDir = resolve(mcpDir, 'tools')
  const names: string[] = []
  for (const file of readdirSync(toolsDir).filter((f) => f.endsWith('.ts'))) {
    const source = ts.createSourceFile(
      file,
      readFileSync(resolve(toolsDir, file), 'utf8'),
      ts.ScriptTarget.Latest,
      true,
    )
    const visit = (node: ts.Node) => {
      if (
        ts.isCallExpression(node) &&
        ts.isIdentifier(node.expression) &&
        node.expression.text === 'defineTool'
      ) {
        const config = node.arguments[0]
        if (config && ts.isObjectLiteralExpression(config)) {
          for (const property of config.properties) {
            if (
              ts.isPropertyAssignment(property) &&
              property.name.getText(source) === 'name' &&
              ts.isStringLiteral(property.initializer)
            ) {
              names.push(property.initializer.text)
            }
          }
        }
      }
      ts.forEachChild(node, visit)
    }
    visit(source)
  }
  return names
}

const tools = registeredTools()

test('inbox and browser alert APIs stay in the parity registry', () => {
  for (const file of ['inbox', 'web', 'backend', 'index']) {
    expect(registry.files).toContain(`notifications/${file}.ts`)
  }
})

test('every exported coach and club API function has a registry entry', () => {
  const missing = registry.files.flatMap((file) =>
    exportedFunctions(file)
      .map((name) => `${file}#${name}`)
      .filter((key) => !registry.entries[key]),
  )
  expect(
    missing,
    'Add each function to supabase/functions/mcp/parity.json: an MCP tool or an excluded reason.',
  ).toEqual([])
})

test('every registry entry names an exported function that still exists', () => {
  const stale = Object.keys(registry.entries).filter((key) => {
    const [file, name] = key.split('#')
    try {
      return !exportedFunctions(file).includes(name)
    } catch {
      return true
    }
  })
  expect(stale).toEqual([])
})

test('every entry either maps to registered tools or explains the exclusion', () => {
  const invalid = Object.entries(registry.entries).filter(([, entry]) => {
    const hasTools = Array.isArray(entry.tools) && entry.tools.length > 0
    const hasReason = typeof entry.excluded === 'string' && entry.excluded.trim().length >= 10
    if (hasTools === hasReason) return true
    return hasTools && entry.tools!.some((tool) => !tools.includes(tool))
  })
  expect(invalid.map(([key]) => key)).toEqual([])
})

test('every MCP tool sits on an existing site path or a documented exception', () => {
  const mapped = new Set(Object.values(registry.entries).flatMap((entry) => entry.tools ?? []))
  const orphan = tools.filter(
    (tool) => !mapped.has(tool) && !registry.toolsWithoutSiteFunction[tool],
  )
  expect(orphan).toEqual([])
  expect(new Set(tools).size).toBe(tools.length)
  expect(tools.length).toBeGreaterThan(40)
})
