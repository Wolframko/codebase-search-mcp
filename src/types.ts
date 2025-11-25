/**
 * Type definitions for codebase search package
 */

// ========== Embedder Types ==========

export interface IEmbedder {
  /**
   * Creates embeddings for the given texts
   * @param texts Array of text strings to create embeddings for
   * @param model Optional model ID to use for embeddings
   * @returns Promise resolving to an EmbeddingResponse
   */
  createEmbeddings(texts: string[], model?: string): Promise<EmbeddingResponse>

  /**
   * Validates the embedder configuration by testing connectivity and credentials
   * @returns Promise resolving to validation result with success status and optional error message
   */
  validateConfiguration(): Promise<{ valid: boolean; error?: string }>

  readonly embedderInfo: EmbedderInfo
}

export interface EmbeddingResponse {
  embeddings: number[][]
  usage?: {
    promptTokens: number
    totalTokens: number
  }
}

export interface EmbedderInfo {
  name: string
  model?: string
}

// ========== Vector Store Types ==========

export interface IVectorStore {
  /**
   * Initializes the vector store
   * @returns Promise resolving to boolean indicating if a new collection was created
   */
  initialize(): Promise<boolean>

  /**
   * Upserts points into the vector store
   * @param points Array of points to upsert
   */
  upsertPoints(points: VectorPoint[]): Promise<void>

  /**
   * Searches for similar vectors
   * @param queryVector Vector to search for
   * @param directoryPrefix Optional directory prefix to filter results
   * @param minScore Optional minimum score threshold
   * @param maxResults Optional maximum number of results to return
   * @returns Promise resolving to search results
   */
  search(
    queryVector: number[],
    directoryPrefix?: string,
    minScore?: number,
    maxResults?: number
  ): Promise<VectorStoreSearchResult[]>

  /**
   * Deletes points by file path
   * @param filePath Path of the file to delete points for
   */
  deletePointsByFilePath(filePath: string): Promise<void>

  /**
   * Deletes points for multiple file paths
   * @param filePaths Array of file paths to delete points for
   */
  deletePointsByMultipleFilePaths(filePaths: string[]): Promise<void>

  /**
   * Clears all points from the collection
   */
  clearCollection(): Promise<void>

  /**
   * Checks if the collection exists and has indexed points
   * @returns Promise resolving to boolean indicating if the collection has data
   */
  hasIndexedData(): Promise<boolean>

  /**
   * Marks the indexing process as complete
   */
  markIndexingComplete(): Promise<void>

  /**
   * Marks the indexing process as incomplete
   */
  markIndexingIncomplete(): Promise<void>
}

export interface VectorPoint {
  id: string
  vector: number[]
  payload: Record<string, unknown>
}

export interface VectorStoreSearchResult {
  id: string | number
  score: number
  payload?: Payload | null
}

export interface Payload {
  filePath: string
  codeChunk: string
  startLine: number
  endLine: number
  pathSegments?: Record<string, string>
  segmentHash?: string
}

// ========== Parser Types ==========

export interface ICodeParser {
  /**
   * Parses a code file into code blocks
   * @param filePath Path to the file to parse
   * @param options Optional parsing options
   * @returns Promise resolving to array of code blocks
   */
  parseFile(
    filePath: string,
    options?: {
      content?: string
      fileHash?: string
    }
  ): Promise<CodeBlock[]>
}

export interface CodeBlock {
  file_path: string
  start_line: number
  end_line: number
  content: string
  segmentHash: string
}

// ========== Scanner Types ==========

export interface IDirectoryScanner {
  /**
   * Recursively scans a directory for code blocks in supported files
   * @param directory The directory to scan
   * @param onError Optional error handler callback
   * @param onBlocksIndexed Optional callback for when blocks are indexed
   * @param onFileParsed Optional callback for when a file is parsed
   * @returns Promise resolving to scan statistics
   */
  scanDirectory(
    directory: string,
    onError?: (error: Error) => void,
    onBlocksIndexed?: (indexedCount: number) => void,
    onFileParsed?: (fileBlockCount: number) => void
  ): Promise<ScanResult>
}

export interface ScanResult {
  stats: {
    processed: number
    skipped: number
  }
  totalBlockCount: number
}

// ========== Cache Types ==========

export interface ICacheManager {
  /**
   * Initializes the cache manager by loading the cache file
   */
  initialize(): Promise<void>

  /**
   * Gets the hash for a file path
   * @param filePath Path to the file
   * @returns The hash for the file or undefined if not found
   */
  getHash(filePath: string): string | undefined

  /**
   * Updates the hash for a file path
   * @param filePath Path to the file
   * @param hash New hash value
   */
  updateHash(filePath: string, hash: string): void

  /**
   * Deletes the hash for a file path
   * @param filePath Path to the file
   */
  deleteHash(filePath: string): void

  /**
   * Gets a copy of all file hashes
   * @returns A copy of the file hashes record
   */
  getAllHashes(): Record<string, string>

  /**
   * Clears the cache file
   */
  clearCacheFile(): Promise<void>
}

// ========== Configuration Types ==========

export interface CodebaseSearchConfig {
  qdrantUrl: string
  qdrantApiKey?: string
  openaiApiKey: string
  embeddingModel: string
  cacheDir: string
  workspacePath: string
  vectorSize?: number
}

export interface SearchOptions {
  query: string
  directoryPrefix?: string
  minScore?: number
  maxResults?: number
}

export interface SearchResult {
  filePath: string
  score: number
  startLine: number
  endLine: number
  codeChunk: string
}

// ========== Constants ==========

export const CONSTANTS = {
  // Parser
  MAX_BLOCK_CHARS: 1000,
  MIN_BLOCK_CHARS: 50,
  MIN_CHUNK_REMAINDER_CHARS: 200,
  MAX_CHARS_TOLERANCE_FACTOR: 1.15,

  // Search
  DEFAULT_SEARCH_MIN_SCORE: 0.7,
  DEFAULT_MAX_SEARCH_RESULTS: 15,

  // File Watcher
  QDRANT_CODE_BLOCK_NAMESPACE: 'f47ac10b-58cc-4372-a567-0e02b2c3d479',
  MAX_FILE_SIZE_BYTES: 1 * 1024 * 1024, // 1MB

  // Directory Scanner
  MAX_LIST_FILES_LIMIT: 50000,
  BATCH_SEGMENT_THRESHOLD: 60,
  MAX_BATCH_RETRIES: 3,
  INITIAL_RETRY_DELAY_MS: 500,
  PARSING_CONCURRENCY: 10,
  MAX_PENDING_BATCHES: 20,

  // OpenAI Embedder
  MAX_BATCH_TOKENS: 100000,
  MAX_ITEM_TOKENS: 8191,
  BATCH_PROCESSING_CONCURRENCY: 10,
}

// Supported file extensions for code parsing
export const SUPPORTED_EXTENSIONS = [
  '.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs',
  '.py', '.rs', '.go', '.java', '.cpp', '.c', '.h', '.hpp',
  '.cs', '.rb', '.php', '.swift', '.kt', '.kts',
  '.scala', '.lua', '.sql', '.css', '.html', '.vue',
  '.md', '.markdown', '.json', '.yaml', '.yml', '.toml',
  '.sol', '.zig'
]

