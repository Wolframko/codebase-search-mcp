/**
 * Directory scanner for indexing code files
 */
import { stat, readFile as fsReadFile } from 'fs/promises'
import { createHash } from 'crypto'
import * as path from 'path'
import { v5 as uuidv5 } from 'uuid'
import pLimit from 'p-limit'
import fg from 'fast-glob'
import ignore, { Ignore } from 'ignore'
import type {
  IDirectoryScanner,
  ICodeParser,
  IEmbedder,
  IVectorStore,
  ICacheManager,
  CodeBlock,
  ScanResult,
} from '../types.js'
import { CONSTANTS, SUPPORTED_EXTENSIONS } from '../types.js'

const {
  QDRANT_CODE_BLOCK_NAMESPACE,
  MAX_FILE_SIZE_BYTES,
  BATCH_SEGMENT_THRESHOLD,
  MAX_BATCH_RETRIES,
  INITIAL_RETRY_DELAY_MS,
  PARSING_CONCURRENCY,
  BATCH_PROCESSING_CONCURRENCY,
  MAX_PENDING_BATCHES,
} = CONSTANTS

export class DirectoryScanner implements IDirectoryScanner {
  private readonly batchSegmentThreshold: number

  constructor(
    private readonly embedder: IEmbedder,
    private readonly vectorStore: IVectorStore,
    private readonly codeParser: ICodeParser,
    private readonly cacheManager: ICacheManager,
    private readonly ignoreInstance: Ignore,
    batchSegmentThreshold?: number
  ) {
    this.batchSegmentThreshold = batchSegmentThreshold || BATCH_SEGMENT_THRESHOLD
  }

  /**
   * Recursively scans a directory for code blocks in supported files
   * @param directory The directory to scan
   * @param onError Optional error handler callback
   * @param onBlocksIndexed Optional callback for when blocks are indexed
   * @param onFileParsed Optional callback for when a file is parsed
   * @returns Promise resolving to scan statistics
   */
  public async scanDirectory(
    directory: string,
    onError?: (error: Error) => void,
    onBlocksIndexed?: (indexedCount: number) => void,
    onFileParsed?: (fileBlockCount: number) => void
  ): Promise<ScanResult> {
    // Get all files recursively
    const allPaths = await this.listFiles(directory)

    // Filter by supported extensions and ignore patterns
    const supportedPaths = allPaths.filter((filePath) => {
      const ext = path.extname(filePath).toLowerCase()
      const relativeFilePath = path.relative(directory, filePath)

      // Check against supported extensions
      if (!SUPPORTED_EXTENSIONS.includes(ext)) {
        return false
      }

      // Check against ignore patterns
      if (this.ignoreInstance.ignores(relativeFilePath)) {
        return false
      }

      return true
    })

    // Initialize tracking variables
    const processedFiles = new Set<string>()
    let processedCount = 0
    let skippedCount = 0

    // Initialize parallel processing tools
    const parseLimiter = pLimit(PARSING_CONCURRENCY)
    const batchLimiter = pLimit(BATCH_PROCESSING_CONCURRENCY)

    // Shared batch accumulators
    let currentBatchBlocks: CodeBlock[] = []
    let currentBatchTexts: string[] = []
    let currentBatchFileInfos: { filePath: string; fileHash: string; isNew: boolean }[] = []
    const activeBatchPromises = new Set<Promise<void>>()
    let pendingBatchCount = 0

    // Initialize block counter
    let totalBlockCount = 0

    // Process all files in parallel with concurrency control
    const parsePromises = supportedPaths.map((filePath) =>
      parseLimiter(async () => {
        try {
          // Check file size
          const stats = await stat(filePath)
          if (stats.size > MAX_FILE_SIZE_BYTES) {
            skippedCount++
            return
          }

          // Read file content
          const content = await fsReadFile(filePath, 'utf-8')

          // Calculate current hash
          const currentFileHash = createHash('sha256').update(content).digest('hex')
          processedFiles.add(filePath)

          // Check against cache
          const cachedFileHash = this.cacheManager.getHash(filePath)
          const isNewFile = !cachedFileHash
          if (cachedFileHash === currentFileHash) {
            // File is unchanged
            skippedCount++
            return
          }

          // File is new or changed - parse it
          const blocks = await this.codeParser.parseFile(filePath, { content, fileHash: currentFileHash })
          const fileBlockCount = blocks.length
          onFileParsed?.(fileBlockCount)
          processedCount++

          // Process embeddings if configured
          if (this.embedder && this.vectorStore && blocks.length > 0) {
            // Add to batch accumulators
            let addedBlocksFromFile = false
            for (const block of blocks) {
              const trimmedContent = block.content.trim()
              if (trimmedContent) {
                currentBatchBlocks.push(block)
                currentBatchTexts.push(trimmedContent)
                addedBlocksFromFile = true

                // Check if batch threshold is met
                if (currentBatchBlocks.length >= this.batchSegmentThreshold) {
                  // Wait if we've reached the maximum pending batches
                  while (pendingBatchCount >= MAX_PENDING_BATCHES) {
                    await Promise.race(activeBatchPromises)
                  }

                  // Copy current batch data and clear accumulators
                  const batchBlocks = [...currentBatchBlocks]
                  const batchTexts = [...currentBatchTexts]
                  const batchFileInfos = [...currentBatchFileInfos]
                  currentBatchBlocks = []
                  currentBatchTexts = []
                  currentBatchFileInfos = []

                  // Increment pending batch count
                  pendingBatchCount++

                  // Queue batch processing
                  const batchPromise = batchLimiter(() =>
                    this.processBatch(batchBlocks, batchTexts, batchFileInfos, directory, onError, onBlocksIndexed)
                  )
                  activeBatchPromises.add(batchPromise)

                  // Clean up completed promises
                  batchPromise.finally(() => {
                    activeBatchPromises.delete(batchPromise)
                    pendingBatchCount--
                  })
                }
              }
            }

            // Add file info once per file
            if (addedBlocksFromFile) {
              totalBlockCount += fileBlockCount
              currentBatchFileInfos.push({
                filePath,
                fileHash: currentFileHash,
                isNew: isNewFile,
              })
            }
          } else {
            // Only update hash if not being processed in a batch
            await this.cacheManager.updateHash(filePath, currentFileHash)
          }
        } catch (error) {
          console.error(`Error processing file ${filePath}:`, error)
          if (onError) {
            onError(
              error instanceof Error
                ? new Error(`${error.message} (File: ${filePath})`)
                : new Error(`Unknown error processing file: ${filePath}`)
            )
          }
        }
      })
    )

    // Wait for all parsing to complete
    await Promise.all(parsePromises)

    // Process any remaining items in batch
    if (currentBatchBlocks.length > 0) {
      pendingBatchCount++
      const batchPromise = batchLimiter(() =>
        this.processBatch(currentBatchBlocks, currentBatchTexts, currentBatchFileInfos, directory, onError, onBlocksIndexed)
      )
      activeBatchPromises.add(batchPromise)
      batchPromise.finally(() => {
        activeBatchPromises.delete(batchPromise)
        pendingBatchCount--
      })
    }

    // Wait for all batch processing to complete
    await Promise.all(activeBatchPromises)

    // Handle deleted files
    const oldHashes = this.cacheManager.getAllHashes()
    for (const cachedFilePath of Object.keys(oldHashes)) {
      if (!processedFiles.has(cachedFilePath)) {
        // File was deleted or is no longer supported/indexed
        if (this.vectorStore) {
          try {
            await this.vectorStore.deletePointsByFilePath(cachedFilePath)
            await this.cacheManager.deleteHash(cachedFilePath)
          } catch (error: unknown) {
            console.error(`Failed to delete points for ${cachedFilePath}:`, error)
            if (onError) {
              onError(
                error instanceof Error
                  ? new Error(`${error.message} (File: ${cachedFilePath})`)
                  : new Error(`Unknown error deleting points for file: ${cachedFilePath}`)
              )
            }
          }
        }
      }
    }

    return {
      stats: {
        processed: processedCount,
        skipped: skippedCount,
      },
      totalBlockCount,
    }
  }

  /**
   * Lists all files in a directory recursively
   */
  private async listFiles(directory: string): Promise<string[]> {
    const patterns = [
      '**/*', // All files
      '!**/node_modules/**', // Ignore node_modules
      '!**/.git/**', // Ignore .git
      '!**/dist/**', // Ignore dist
      '!**/build/**', // Ignore build
    ]

    const files = await fg(patterns, {
      cwd: directory,
      absolute: true,
      dot: false,
      onlyFiles: true,
      followSymbolicLinks: false,
    })

    return files
  }

  /**
   * Processes a batch of code blocks
   */
  private async processBatch(
    batchBlocks: CodeBlock[],
    batchTexts: string[],
    batchFileInfos: { filePath: string; fileHash: string; isNew: boolean }[],
    workspaceRoot: string,
    onError?: (error: Error) => void,
    onBlocksIndexed?: (indexedCount: number) => void
  ): Promise<void> {
    if (batchBlocks.length === 0) return

    let attempts = 0
    let success = false
    let lastError: Error | null = null

    while (attempts < MAX_BATCH_RETRIES && !success) {
      attempts++
      try {
        // Delete existing points for modified files
        const uniqueFilePaths = [
          ...new Set(
            batchFileInfos
              .filter((info) => !info.isNew) // Only modified files (not new)
              .map((info) => info.filePath)
          ),
        ]
        if (uniqueFilePaths.length > 0) {
          await this.vectorStore.deletePointsByMultipleFilePaths(uniqueFilePaths)
        }

        // Create embeddings for batch
        const { embeddings } = await this.embedder.createEmbeddings(batchTexts)

        // Prepare points for Qdrant
        const points = batchBlocks.map((block, index) => {
          const relativePath = path.relative(workspaceRoot, block.file_path)

          // Use segmentHash for unique ID generation
          const pointId = uuidv5(block.segmentHash, QDRANT_CODE_BLOCK_NAMESPACE)

          return {
            id: pointId,
            vector: embeddings[index],
            payload: {
              filePath: relativePath,
              codeChunk: block.content,
              startLine: block.start_line,
              endLine: block.end_line,
              segmentHash: block.segmentHash,
            },
          }
        })

        // Upsert points to Qdrant
        await this.vectorStore.upsertPoints(points)
        onBlocksIndexed?.(batchBlocks.length)

        // Update hashes for successfully processed files in this batch
        for (const fileInfo of batchFileInfos) {
          await this.cacheManager.updateHash(fileInfo.filePath, fileInfo.fileHash)
        }
        success = true
      } catch (error) {
        lastError = error as Error
        console.error(`Error processing batch (attempt ${attempts}):`, error)

        if (attempts < MAX_BATCH_RETRIES) {
          const delay = INITIAL_RETRY_DELAY_MS * Math.pow(2, attempts - 1)
          await new Promise((resolve) => setTimeout(resolve, delay))
        }
      }
    }

    if (!success && lastError) {
      console.error(`Failed to process batch after ${MAX_BATCH_RETRIES} attempts`)
      if (onError) {
        onError(new Error(`Failed to process batch after ${MAX_BATCH_RETRIES} attempts: ${lastError.message}`))
      }
    }
  }
}

/**
 * Creates an ignore instance from .gitignore file
 */
export async function createIgnoreFromGitignore(workspacePath: string): Promise<Ignore> {
  const ignoreInstance = ignore()
  
  try {
    const gitignorePath = path.join(workspacePath, '.gitignore')
    const content = await fsReadFile(gitignorePath, 'utf8')
    ignoreInstance.add(content)
    ignoreInstance.add('.gitignore')
  } catch (error: unknown) {
    // .gitignore doesn't exist or can't be read, that's okay
    if (error instanceof Error && 'code' in error && error.code !== 'ENOENT') {
      console.warn('Failed to read .gitignore:', error.message)
    }
  }

  return ignoreInstance
}

