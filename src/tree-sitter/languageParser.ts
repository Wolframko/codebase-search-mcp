/**
 * Tree-sitter language parser loader
 * Uses WASM bindings for cross-platform support
 */
import * as path from 'path'
import { fileURLToPath } from 'url'
import { Parser as ParserT, Language as LanguageT, Query as QueryT } from 'web-tree-sitter'
import {
  javascriptQuery,
  typescriptQuery,
  tsxQuery,
  pythonQuery,
  rustQuery,
  goQuery,
  cppQuery,
  cQuery,
  csharpQuery,
  rubyQuery,
  javaQuery,
  phpQuery,
  htmlQuery,
  swiftQuery,
  kotlinQuery,
  cssQuery,
  ocamlQuery,
  solidityQuery,
  tomlQuery,
  vueQuery,
  luaQuery,
  systemrdlQuery,
  tlaPlusQuery,
  zigQuery,
  embeddedTemplateQuery,
  elispQuery,
  elixirQuery,
} from './queries/index.js'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

export interface LanguageParser {
  [key: string]: {
    parser: ParserT
    query: QueryT
  }
}

async function loadLanguage(langName: string, sourceDirectory?: string): Promise<LanguageT> {
  const baseDir = sourceDirectory || __dirname
  const wasmPath = path.join(baseDir, `tree-sitter-${langName}.wasm`)

  try {
    const Parser = await import('web-tree-sitter')
    return await Parser.default.Language.load(wasmPath)
  } catch (error) {
    console.error(`Error loading language: ${wasmPath}: ${error instanceof Error ? error.message : error}`)
    throw error
  }
}

let isParserInitialized = false

/**
 * Loads required language parsers based on file extensions
 * 
 * Uses web-tree-sitter and tree-sitter-wasms which provides auto-updating
 * prebuilt WASM binaries for tree-sitter's language parsers.
 * 
 * This function loads WASM modules for relevant language parsers based on input files:
 * 1. Extracts unique file extensions
 * 2. Maps extensions to language names
 * 3. Loads corresponding WASM files (containing grammar rules)
 * 4. Uses WASM modules to initialize tree-sitter parsers
 * 
 * This approach optimizes performance by loading only necessary parsers once for all relevant files.
 * 
 * @param filesToParse Array of file paths to parse
 * @param sourceDirectory Optional directory containing WASM files
 * @returns Object mapping file extensions to parser and query objects
 */
export async function loadRequiredLanguageParsers(filesToParse: string[], sourceDirectory?: string): Promise<LanguageParser> {
  const Parser = await import('web-tree-sitter')
  const ParserClass = Parser.default

  if (!isParserInitialized) {
    try {
      await ParserClass.init()
      isParserInitialized = true
    } catch (error) {
      console.error(`Error initializing parser: ${error instanceof Error ? error.message : error}`)
      throw error
    }
  }

  const extensionsToLoad = new Set(filesToParse.map((file) => path.extname(file).toLowerCase().slice(1)))
  const parsers: LanguageParser = {}

  for (const ext of extensionsToLoad) {
    let language: LanguageT
    let query: QueryT
    let parserKey = ext // Default to using extension as key

    switch (ext) {
      case 'js':
      case 'jsx':
      case 'json':
      case 'mjs':
      case 'cjs':
        language = await loadLanguage('javascript', sourceDirectory)
        query = new ParserClass.Query(language, javascriptQuery)
        break
      case 'ts':
        language = await loadLanguage('typescript', sourceDirectory)
        query = new ParserClass.Query(language, typescriptQuery)
        break
      case 'tsx':
        language = await loadLanguage('tsx', sourceDirectory)
        query = new ParserClass.Query(language, tsxQuery)
        break
      case 'py':
        language = await loadLanguage('python', sourceDirectory)
        query = new ParserClass.Query(language, pythonQuery)
        break
      case 'rs':
        language = await loadLanguage('rust', sourceDirectory)
        query = new ParserClass.Query(language, rustQuery)
        break
      case 'go':
        language = await loadLanguage('go', sourceDirectory)
        query = new ParserClass.Query(language, goQuery)
        break
      case 'cpp':
      case 'hpp':
        language = await loadLanguage('cpp', sourceDirectory)
        query = new ParserClass.Query(language, cppQuery)
        break
      case 'c':
      case 'h':
        language = await loadLanguage('c', sourceDirectory)
        query = new ParserClass.Query(language, cQuery)
        break
      case 'cs':
        language = await loadLanguage('c_sharp', sourceDirectory)
        query = new ParserClass.Query(language, csharpQuery)
        break
      case 'rb':
        language = await loadLanguage('ruby', sourceDirectory)
        query = new ParserClass.Query(language, rubyQuery)
        break
      case 'java':
        language = await loadLanguage('java', sourceDirectory)
        query = new ParserClass.Query(language, javaQuery)
        break
      case 'php':
        language = await loadLanguage('php', sourceDirectory)
        query = new ParserClass.Query(language, phpQuery)
        break
      case 'swift':
        language = await loadLanguage('swift', sourceDirectory)
        query = new ParserClass.Query(language, swiftQuery)
        break
      case 'kt':
      case 'kts':
        language = await loadLanguage('kotlin', sourceDirectory)
        query = new ParserClass.Query(language, kotlinQuery)
        break
      case 'css':
        language = await loadLanguage('css', sourceDirectory)
        query = new ParserClass.Query(language, cssQuery)
        break
      case 'html':
        language = await loadLanguage('html', sourceDirectory)
        query = new ParserClass.Query(language, htmlQuery)
        break
      case 'ml':
      case 'mli':
        language = await loadLanguage('ocaml', sourceDirectory)
        query = new ParserClass.Query(language, ocamlQuery)
        break
      case 'scala':
        language = await loadLanguage('scala', sourceDirectory)
        query = new ParserClass.Query(language, luaQuery) // Temporarily use Lua query until Scala is implemented
        break
      case 'sol':
        language = await loadLanguage('solidity', sourceDirectory)
        query = new ParserClass.Query(language, solidityQuery)
        break
      case 'toml':
        language = await loadLanguage('toml', sourceDirectory)
        query = new ParserClass.Query(language, tomlQuery)
        break
      case 'vue':
        language = await loadLanguage('vue', sourceDirectory)
        query = new ParserClass.Query(language, vueQuery)
        break
      case 'lua':
        language = await loadLanguage('lua', sourceDirectory)
        query = new ParserClass.Query(language, luaQuery)
        break
      case 'rdl':
        language = await loadLanguage('systemrdl', sourceDirectory)
        query = new ParserClass.Query(language, systemrdlQuery)
        break
      case 'tla':
        language = await loadLanguage('tlaplus', sourceDirectory)
        query = new ParserClass.Query(language, tlaPlusQuery)
        break
      case 'zig':
        language = await loadLanguage('zig', sourceDirectory)
        query = new ParserClass.Query(language, zigQuery)
        break
      case 'ejs':
      case 'erb':
        parserKey = 'embedded_template' // Use same key for both extensions
        language = await loadLanguage('embedded_template', sourceDirectory)
        query = new ParserClass.Query(language, embeddedTemplateQuery)
        break
      case 'el':
        language = await loadLanguage('elisp', sourceDirectory)
        query = new ParserClass.Query(language, elispQuery)
        break
      case 'ex':
      case 'exs':
        language = await loadLanguage('elixir', sourceDirectory)
        query = new ParserClass.Query(language, elixirQuery)
        break
      default:
        throw new Error(`Unsupported language: ${ext}`)
    }

    const parser = new ParserClass()
    parser.setLanguage(language)
    parsers[parserKey] = { parser, query }
  }

  return parsers
}

