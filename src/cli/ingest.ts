/**
 * CLI for ingesting and indexing a codebase
 */
import { Command } from 'commander'
import { OpenAiEmbedder } from '../core/embedder.js'
import { QdrantVectorStore } from '../core/vector-store.js'
import { CodeParser } from '../core/parser.js'
import { CacheManager } from '../core/cache.js'
import { DirectoryScanner, createIgnoreFromGitignore } from '../core/scanner.js'
import * as path from 'path'
import * as os from 'os'

interface IngestOptions {
  qdrantUrl?: string
  qdrantApiKey?: string
  openaiApiKey?: string
  model?: string
  cacheDir?: string
  batchSize?: string
}

/**
 * Determine vector size based on model name
 */
function getVectorSize(model: string): number {
  if (model.includes('text-embedding-3-large')) {
    return 3072
  } else if (model.includes('text-embedding-3-small')) {
    return 1536
  } else if (model.includes('text-embedding-ada-002')) {
    return 1536
  }
  // Default to text-embedding-3-small size
  return 1536
}

/**
 * Format duration in human-readable format
 */
function formatDuration(ms: number): string {
  const seconds = Math.floor(ms / 1000)
  const minutes = Math.floor(seconds / 60)
  const hours = Math.floor(minutes / 60)

  if (hours > 0) {
    return `${hours}h ${minutes % 60}m ${seconds % 60}s`
  } else if (minutes > 0) {
    return `${minutes}m ${seconds % 60}s`
  } else {
    return `${seconds}s`
  }
}

/**
 * Main ingest command
 */
export async function ingestCommand(directory: string, options: IngestOptions) {
  const startTime = Date.now()

  // Resolve directory to absolute path
  const absoluteDirectory = path.resolve(directory)

  // Get configuration from options or environment variables
  const qdrantUrl = options.qdrantUrl || process.env.QDRANT_URL || 'http://localhost:6333'
  const qdrantApiKey = options.qdrantApiKey || process.env.QDRANT_API_KEY
  const openaiApiKey = options.openaiApiKey || process.env.OPENAI_API_KEY
  const model = options.model || process.env.EMBEDDING_MODEL || 'text-embedding-3-small'
  const cacheDir = options.cacheDir || process.env.CACHE_DIR || path.join(os.homedir(), '.codebase-search-cache')
  const batchSize = options.batchSize ? parseInt(options.batchSize) : 60

  // Validate required options
  if (!openaiApiKey) {
    console.error('Error: OpenAI API key is required (use --openai-api-key or OPENAI_API_KEY env var)')
    process.exit(1)
  }

  console.log('🚀 Codebase Ingestion Starting...')
  console.log(`📁 Directory: ${absoluteDirectory}`)
  console.log(`🔌 Qdrant URL: ${qdrantUrl}`)
  console.log(`🤖 Embedding Model: ${model}`)
  console.log(`💾 Cache Directory: ${cacheDir}`)
  console.log(`📦 Batch Size: ${batchSize}`)
  console.log()

  try {
    // Determine vector size based on model
    const vectorSize = getVectorSize(model)

    // Initialize components
    console.log('⚙️  Initializing components...')
    const embedder = new OpenAiEmbedder(openaiApiKey, model)
    const vectorStore = new QdrantVectorStore(absoluteDirectory, qdrantUrl, vectorSize, qdrantApiKey)
    const codeParser = new CodeParser()
    const cacheManager = new CacheManager(cacheDir, absoluteDirectory)
    const ignoreInstance = await createIgnoreFromGitignore(absoluteDirectory)
    const scanner = new DirectoryScanner(embedder, vectorStore, codeParser, cacheManager, ignoreInstance, batchSize)

    // Validate embedder configuration
    console.log('🔑 Validating OpenAI API key...')
    const validation = await embedder.validateConfiguration()
    if (!validation.valid) {
      console.error(`❌ Embedder validation failed: ${validation.error}`)
      process.exit(1)
    }
    console.log('✅ OpenAI API key validated')

    // Initialize cache
    console.log('💾 Loading cache...')
    await cacheManager.initialize()
    console.log('✅ Cache loaded')

    // Initialize vector store
    console.log('🗄️  Initializing vector store...')
    const collectionCreated = await vectorStore.initialize()
    if (collectionCreated) {
      console.log('✅ New collection created')
      await cacheManager.clearCacheFile()
    } else {
      console.log('✅ Existing collection found')
    }

    // Mark indexing as incomplete
    await vectorStore.markIndexingIncomplete()

    // Set up progress tracking
    let filesProcessed = 0
    let filesSkipped = 0
    let blocksIndexed = 0
    const errors: Error[] = []

    console.log()
    console.log('📊 Scanning directory and indexing files...')
    console.log('━'.repeat(50))

    // Run the scan
    const result = await scanner.scanDirectory(
      absoluteDirectory,
      (error) => {
        errors.push(error)
        console.error(`⚠️  ${error.message}`)
      },
      (count) => {
        blocksIndexed += count
        // Update progress
        process.stdout.write(`\r📝 Processed: ${filesProcessed} | Skipped: ${filesSkipped} | Blocks: ${blocksIndexed}`)
      },
      (_fileBlockCount) => {
        filesProcessed++
        if (filesProcessed % 10 === 0) {
          process.stdout.write(`\r📝 Processed: ${filesProcessed} | Skipped: ${filesSkipped} | Blocks: ${blocksIndexed}`)
        }
      }
    )

    // Update final counts
    filesProcessed = result.stats.processed
    filesSkipped = result.stats.skipped

    // Mark indexing as complete
    await vectorStore.markIndexingComplete()

    // Print final results
    console.log()
    console.log('━'.repeat(50))
    console.log()
    console.log('✅ Indexing Complete!')
    console.log()
    console.log('📊 Summary:')
    console.log(`   Files Processed: ${filesProcessed}`)
    console.log(`   Files Skipped: ${filesSkipped}`)
    console.log(`   Code Blocks Indexed: ${blocksIndexed}`)
    console.log(`   Errors: ${errors.length}`)
    console.log(`   Duration: ${formatDuration(Date.now() - startTime)}`)
    console.log()

    if (errors.length > 0) {
      console.log(`⚠️  ${errors.length} errors occurred during indexing`)
    }

    console.log('🎉 Your codebase is now searchable!')
    console.log()
  } catch (error) {
    console.error()
    console.error('❌ Fatal error during ingestion:')
    console.error(error instanceof Error ? error.message : String(error))
    process.exit(1)
  }
}

/**
 * Create the CLI program
 */
export function createIngestCLI() {
  const program = new Command()

  program
    .name('codebase-search')
    .description('Ingest and index a codebase for semantic search')
    .version('0.0.1')

  program
    .command('ingest <directory>')
    .description('Index a codebase directory')
    .option('--qdrant-url <url>', 'Qdrant server URL')
    .option('--qdrant-api-key <key>', 'Qdrant API key')
    .option('--openai-api-key <key>', 'OpenAI API key')
    .option('--model <model>', 'OpenAI embedding model (default: text-embedding-3-small)')
    .option('--cache-dir <path>', 'Cache directory path')
    .option('--batch-size <size>', 'Number of code blocks to batch for embedding')
    .action(ingestCommand)

  return program
}

