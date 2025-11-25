/**
 * Code parser implementation using tree-sitter
 */
import { readFile } from 'fs/promises'
import { createHash } from 'crypto'
import * as path from 'path'
import type { SyntaxNode } from 'web-tree-sitter'
import { loadRequiredLanguageParsers, LanguageParser } from '../tree-sitter/languageParser.js'
import { parseMarkdown } from '../tree-sitter/markdownParser.js'
import type { ICodeParser, CodeBlock } from '../types.js'
import { CONSTANTS, SUPPORTED_EXTENSIONS } from '../types.js'

const { MAX_BLOCK_CHARS, MIN_BLOCK_CHARS, MIN_CHUNK_REMAINDER_CHARS, MAX_CHARS_TOLERANCE_FACTOR } = CONSTANTS

/**
 * Implementation of the code parser interface
 */
export class CodeParser implements ICodeParser {
  private loadedParsers: LanguageParser = {}
  private pendingLoads: Map<string, Promise<LanguageParser>> = new Map()

  /**
   * Parses a code file into code blocks
   * @param filePath Path to the file to parse
   * @param options Optional parsing options
   * @returns Promise resolving to array of code blocks
   */
  async parseFile(
    filePath: string,
    options?: {
      content?: string
      fileHash?: string
    }
  ): Promise<CodeBlock[]> {
    // Get file extension
    const ext = path.extname(filePath).toLowerCase()

    // Skip if not a supported language
    if (!this.isSupportedLanguage(ext)) {
      return []
    }

    // Get file content
    let content: string
    let fileHash: string

    if (options?.content) {
      content = options.content
      fileHash = options.fileHash || this.createFileHash(content)
    } else {
      try {
        content = await readFile(filePath, 'utf8')
        fileHash = this.createFileHash(content)
      } catch (error) {
        console.error(`Error reading file ${filePath}:`, error)
        return []
      }
    }

    // Parse the file
    return this.parseContent(filePath, content, fileHash)
  }

  /**
   * Checks if a language is supported
   * @param extension File extension
   * @returns Boolean indicating if the language is supported
   */
  private isSupportedLanguage(extension: string): boolean {
    return SUPPORTED_EXTENSIONS.includes(extension)
  }

  /**
   * Creates a hash for a file
   * @param content File content
   * @returns Hash string
   */
  private createFileHash(content: string): string {
    return createHash('sha256').update(content).digest('hex')
  }

  /**
   * Parses file content into code blocks
   * @param filePath Path to the file
   * @param content File content
   * @param fileHash File hash
   * @returns Array of code blocks
   */
  private async parseContent(filePath: string, content: string, fileHash: string): Promise<CodeBlock[]> {
    const ext = path.extname(filePath).slice(1).toLowerCase()
    const seenSegmentHashes = new Set<string>()

    // Handle markdown files specially
    if (ext === 'md' || ext === 'markdown') {
      return this.parseMarkdownContent(filePath, content, fileHash, seenSegmentHashes)
    }

    // Check if we already have the parser loaded
    if (!this.loadedParsers[ext]) {
      const pendingLoad = this.pendingLoads.get(ext)
      if (pendingLoad) {
        try {
          await pendingLoad
        } catch (error) {
          console.error(`Error in pending parser load for ${filePath}:`, error)
          return []
        }
      } else {
        const loadPromise = loadRequiredLanguageParsers([filePath])
        this.pendingLoads.set(ext, loadPromise)
        try {
          const newParsers = await loadPromise
          if (newParsers) {
            this.loadedParsers = { ...this.loadedParsers, ...newParsers }
          }
        } catch (error) {
          console.error(`Error loading language parser for ${filePath}:`, error)
          return []
        } finally {
          this.pendingLoads.delete(ext)
        }
      }
    }

    const language = this.loadedParsers[ext]
    if (!language) {
      console.warn(`No parser available for file extension: ${ext}`)
      return []
    }

    const tree = language.parser.parse(content)
    const captures = tree ? language.query.captures(tree.rootNode) : []

    // Check if captures are empty
    if (captures.length === 0) {
      if (content.length >= MIN_BLOCK_CHARS) {
        // Perform fallback chunking if content is large enough
        const blocks = this._performFallbackChunking(filePath, content, fileHash, seenSegmentHashes)
        return blocks
      } else {
        // Return empty if content is too small for fallback
        return []
      }
    }

    const results: CodeBlock[] = []

    // Process captures if not empty
    const queue: SyntaxNode[] = Array.from(captures).map((capture) => capture.node)

    while (queue.length > 0) {
      const currentNode = queue.shift()!

      // Check if the node meets the minimum character requirement
      if (currentNode.text.length >= MIN_BLOCK_CHARS) {
        // If it also exceeds the maximum character limit, try to break it down
        if (currentNode.text.length > MAX_BLOCK_CHARS * MAX_CHARS_TOLERANCE_FACTOR) {
          if (currentNode.children.filter((child: SyntaxNode | null) => child !== null).length > 0) {
            // If it has children, process them instead
            queue.push(...currentNode.children.filter((child: SyntaxNode | null) => child !== null) as SyntaxNode[])
          } else {
            // If it's a leaf node, chunk it
            const chunkedBlocks = this._chunkLeafNodeByLines(currentNode, filePath, fileHash, seenSegmentHashes)
            results.push(...chunkedBlocks)
          }
        } else {
          // Node meets min chars and is within max chars, create a block
          const identifier =
            currentNode.childForFieldName('name')?.text ||
            currentNode.children.find((c: SyntaxNode | null) => c?.type === 'identifier')?.text ||
            ''

          const codeBlock = this._createCodeBlock(
            currentNode.text,
            currentNode.startPosition.row + 1,
            currentNode.endPosition.row + 1,
            filePath,
            fileHash,
            identifier,
            seenSegmentHashes
          )

          if (codeBlock) {
            results.push(codeBlock)
          }
        }
      }
    }

    return results
  }

  /**
   * Parses markdown content into code blocks
   */
  private parseMarkdownContent(
    filePath: string,
    content: string,
    fileHash: string,
    seenSegmentHashes: Set<string>
  ): CodeBlock[] {
    const results: CodeBlock[] = []
    const captures = parseMarkdown(content)

    if (captures.length === 0) {
      return []
    }

    const lines = content.split('\n')

    for (let i = 0; i < captures.length; i++) {
      const capture = captures[i]
      const startLine = capture.node.startPosition.row + 1
      let endLine = capture.node.endPosition.row + 1

      // Find the next header or end of file
      if (i + 1 < captures.length) {
        endLine = captures[i + 1].node.startPosition.row
      } else {
        endLine = lines.length
      }

      const sectionLines = lines.slice(capture.node.startPosition.row, endLine)
      const sectionContent = sectionLines.join('\n').trim()

      if (sectionContent.length >= MIN_BLOCK_CHARS) {
        const codeBlock = this._createCodeBlock(
          sectionContent,
          startLine,
          endLine,
          filePath,
          fileHash,
          capture.node.text,
          seenSegmentHashes
        )

        if (codeBlock) {
          results.push(codeBlock)
        }
      }
    }

    return results
  }

  /**
   * Chunks a large leaf node by lines
   */
  private _chunkLeafNodeByLines(
    node: SyntaxNode,
    filePath: string,
    fileHash: string,
    seenSegmentHashes: Set<string>
  ): CodeBlock[] {
    const results: CodeBlock[] = []
    const lines = node.text.split('\n')
    let currentChunk: string[] = []
    let currentChunkStartLine = node.startPosition.row + 1
    let currentChunkLength = 0

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i]
      const lineLength = line.length + 1 // +1 for newline

      if (currentChunkLength + lineLength > MAX_BLOCK_CHARS && currentChunk.length > 0) {
        // Check if remaining content is too small to form another chunk
        const remainingLines = lines.slice(i)
        const remainingLength = remainingLines.join('\n').length

        if (remainingLength < MIN_CHUNK_REMAINDER_CHARS) {
          // Include remaining in current chunk
          currentChunk.push(...remainingLines)
          const codeBlock = this._createCodeBlock(
            currentChunk.join('\n'),
            currentChunkStartLine,
            node.endPosition.row + 1,
            filePath,
            fileHash,
            '',
            seenSegmentHashes
          )
          if (codeBlock) {
            results.push(codeBlock)
          }
          break
        } else {
          // Save current chunk
          const codeBlock = this._createCodeBlock(
            currentChunk.join('\n'),
            currentChunkStartLine,
            currentChunkStartLine + currentChunk.length - 1,
            filePath,
            fileHash,
            '',
            seenSegmentHashes
          )
          if (codeBlock) {
            results.push(codeBlock)
          }

          // Start new chunk
          currentChunk = [line]
          currentChunkStartLine = node.startPosition.row + 1 + i
          currentChunkLength = lineLength
        }
      } else {
        currentChunk.push(line)
        currentChunkLength += lineLength
      }
    }

    // Handle remaining chunk
    if (currentChunk.length > 0) {
      const codeBlock = this._createCodeBlock(
        currentChunk.join('\n'),
        currentChunkStartLine,
        currentChunkStartLine + currentChunk.length - 1,
        filePath,
        fileHash,
        '',
        seenSegmentHashes
      )
      if (codeBlock) {
        results.push(codeBlock)
      }
    }

    return results
  }

  /**
   * Performs fallback chunking for files that don't have tree-sitter support
   */
  private _performFallbackChunking(
    filePath: string,
    content: string,
    fileHash: string,
    seenSegmentHashes: Set<string>
  ): CodeBlock[] {
    const results: CodeBlock[] = []
    const lines = content.split('\n')
    let currentChunk: string[] = []
    let currentChunkStartLine = 1
    let currentChunkLength = 0

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i]
      const lineLength = line.length + 1

      if (currentChunkLength + lineLength > MAX_BLOCK_CHARS && currentChunk.length > 0) {
        const remainingLines = lines.slice(i)
        const remainingLength = remainingLines.join('\n').length

        if (remainingLength < MIN_CHUNK_REMAINDER_CHARS) {
          currentChunk.push(...remainingLines)
          const codeBlock = this._createCodeBlock(
            currentChunk.join('\n'),
            currentChunkStartLine,
            lines.length,
            filePath,
            fileHash,
            '',
            seenSegmentHashes
          )
          if (codeBlock) {
            results.push(codeBlock)
          }
          break
        } else {
          const codeBlock = this._createCodeBlock(
            currentChunk.join('\n'),
            currentChunkStartLine,
            currentChunkStartLine + currentChunk.length - 1,
            filePath,
            fileHash,
            '',
            seenSegmentHashes
          )
          if (codeBlock) {
            results.push(codeBlock)
          }

          currentChunk = [line]
          currentChunkStartLine = i + 1
          currentChunkLength = lineLength
        }
      } else {
        currentChunk.push(line)
        currentChunkLength += lineLength
      }
    }

    if (currentChunk.length > 0) {
      const codeBlock = this._createCodeBlock(
        currentChunk.join('\n'),
        currentChunkStartLine,
        currentChunkStartLine + currentChunk.length - 1,
        filePath,
        fileHash,
        '',
        seenSegmentHashes
      )
      if (codeBlock) {
        results.push(codeBlock)
      }
    }

    return results
  }

  /**
   * Creates a code block with deduplication
   */
  private _createCodeBlock(
    content: string,
    startLine: number,
    endLine: number,
    filePath: string,
    fileHash: string,
    identifier: string,
    seenSegmentHashes: Set<string>
  ): CodeBlock | null {
    // Create a unique hash for this segment
    const segmentContent = `${filePath}:${startLine}:${endLine}:${content}`
    const segmentHash = createHash('sha256').update(segmentContent).digest('hex')

    // Skip if we've already seen this segment
    if (seenSegmentHashes.has(segmentHash)) {
      return null
    }

    seenSegmentHashes.add(segmentHash)

    return {
      file_path: filePath,
      start_line: startLine,
      end_line: endLine,
      content: content,
      segmentHash: segmentHash,
    }
  }
}

