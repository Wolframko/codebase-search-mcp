/**
 * Main exports for codebase-search-mcp package
 * 
 * A semantic code search tool powered by vector embeddings and MCP.
 * Originally extracted from the Roo-Code project.
 */

// Core components
export { OpenAiEmbedder } from './core/embedder.js'
export { QdrantVectorStore } from './core/vector-store.js'
export { CodeParser } from './core/parser.js'
export { CacheManager } from './core/cache.js'
export { DirectoryScanner, createIgnoreFromGitignore } from './core/scanner.js'

// Services
export { SearchService } from './search-service.js'

// Types
export * from './types.js'

// CLI
export { createIngestCLI, ingestCommand } from './cli/ingest.js'

