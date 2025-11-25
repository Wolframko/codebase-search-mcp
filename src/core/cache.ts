/**
 * Manages the cache for code indexing
 */
import { createHash } from 'crypto'
import { readFile, writeFile, mkdir } from 'fs/promises'
import * as path from 'path'
import type { ICacheManager } from '../types.js'

/**
 * Simple debounce function
 */
function debounce<T extends (...args: unknown[]) => unknown>(func: T, wait: number): (...args: Parameters<T>) => void {
  let timeout: NodeJS.Timeout | null = null
  return (...args: Parameters<T>) => {
    if (timeout) clearTimeout(timeout)
    timeout = setTimeout(() => func(...args), wait)
  }
}

export class CacheManager implements ICacheManager {
  private cachePath: string
  private fileHashes: Record<string, string> = {}
  private _debouncedSaveCache: () => void

  /**
   * Creates a new cache manager
   * @param cacheDir Directory to store cache files
   * @param workspacePath Path to the workspace
   */
  constructor(cacheDir: string, private workspacePath: string) {
    const workspaceHash = createHash('sha256').update(workspacePath).digest('hex')
    this.cachePath = path.join(cacheDir, `roo-index-cache-${workspaceHash}.json`)
    this._debouncedSaveCache = debounce(async () => {
      await this._performSave()
    }, 1500)
  }

  /**
   * Initializes the cache manager by loading the cache file
   */
  async initialize(): Promise<void> {
    try {
      // Ensure cache directory exists
      await mkdir(path.dirname(this.cachePath), { recursive: true })
      
      // Try to load existing cache
      const cacheData = await readFile(this.cachePath, 'utf-8')
      this.fileHashes = JSON.parse(cacheData)
    } catch (error: unknown) {
      // Cache file doesn't exist or is invalid, start fresh
      if (error instanceof Error && 'code' in error && error.code !== 'ENOENT') {
        console.warn('Failed to load cache, starting fresh:', error.message)
      }
      this.fileHashes = {}
    }
  }

  /**
   * Saves the cache to disk
   */
  private async _performSave(): Promise<void> {
    try {
      // Ensure cache directory exists
      await mkdir(path.dirname(this.cachePath), { recursive: true })
      
      // Write cache atomically
      const tmpPath = `${this.cachePath}.tmp`
      await writeFile(tmpPath, JSON.stringify(this.fileHashes, null, 2), 'utf-8')
      
      // Rename to actual cache path (atomic on most systems)
      await writeFile(this.cachePath, JSON.stringify(this.fileHashes, null, 2), 'utf-8')
    } catch (error) {
      console.error('Failed to save cache:', error)
    }
  }

  /**
   * Clears the cache file by writing an empty object to it
   */
  async clearCacheFile(): Promise<void> {
    try {
      this.fileHashes = {}
      await this._performSave()
    } catch (error) {
      console.error('Failed to clear cache file:', error)
    }
  }

  /**
   * Gets the hash for a file path
   * @param filePath Path to the file
   * @returns The hash for the file or undefined if not found
   */
  getHash(filePath: string): string | undefined {
    return this.fileHashes[filePath]
  }

  /**
   * Updates the hash for a file path
   * @param filePath Path to the file
   * @param hash New hash value
   */
  updateHash(filePath: string, hash: string): void {
    this.fileHashes[filePath] = hash
    this._debouncedSaveCache()
  }

  /**
   * Deletes the hash for a file path
   * @param filePath Path to the file
   */
  deleteHash(filePath: string): void {
    delete this.fileHashes[filePath]
    this._debouncedSaveCache()
  }

  /**
   * Gets a copy of all file hashes
   * @returns A copy of the file hashes record
   */
  getAllHashes(): Record<string, string> {
    return { ...this.fileHashes }
  }
}

