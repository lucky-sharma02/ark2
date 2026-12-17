import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';

import { scanWorkspace } from './scanner';
import { chunkFile } from './chunker';
import { computeFileHash, loadHashStore, saveHashStore, getChangedFiles } from './hasher';
import { getEmbeddingsBatch, checkEmbeddingModelAvailable } from './embedder';
import { loadVectorStore, saveVectorStore, removeFileEntries, addEntries, extractImports, extractExports, VectorStore } from './vectorStore';
import { retrieveRelevantChunks } from './retriever';

const CACHE_DIR_NAME = '.rag-cache';

let vectorStore: VectorStore = { entries: [] };
let cacheDir: string = '';
let workspaceRootPath: string = '';
let ragReady = false;

export function getRAGStatus(): { ready: boolean; chunkCount: number } {
    return { ready: ragReady, chunkCount: vectorStore.entries.length };
}

// ----------------------------------------------------------------
// Initialise RAG for the current workspace
// ----------------------------------------------------------------
export async function initRAG(workspaceRoot: string): Promise<void> {
    ragReady = false;
    workspaceRootPath = workspaceRoot;
    cacheDir = path.join(workspaceRoot, CACHE_DIR_NAME);

    if (!fs.existsSync(cacheDir)) {
        fs.mkdirSync(cacheDir, { recursive: true });
    }

    // Load persisted store and hashes immediately so keyword fallback works even if Ollama isn't up yet
    vectorStore = loadVectorStore(cacheDir);
    const hashStore = loadHashStore(cacheDir);

    const available = await checkEmbeddingModelAvailable();
    if (!available) {
        if (vectorStore.entries.length > 0) {
            ragReady = true; // Cached vectors / keyword fallback still usable
        }
        vscode.window.showWarningMessage(
            'Ollama Coder RAG: "nomic-embed-text" not detected (or Ollama is stopped). ' +
            'Start Ollama & run `ollama pull nomic-embed-text` for full semantic search.'
        );
        return;
    }

    const allFiles = scanWorkspace(workspaceRoot);

    // Wipe stale bloated index if hash store far exceeds scanned files
    const storedCount = Object.keys(hashStore).length;
    if (storedCount > Math.max(allFiles.length * 3, 20)) {
        vectorStore = { entries: [] };
        Object.keys(hashStore).forEach(k => delete hashStore[k]);
        saveVectorStore(cacheDir, vectorStore);
        saveHashStore(cacheDir, hashStore);
    }

    const changedFiles = getChangedFiles(allFiles, hashStore);

    const allFileSet = new Set(allFiles);
    const deletedFiles = Object.keys(hashStore).filter(f => !allFileSet.has(f));

    for (const f of deletedFiles) {
        removeFileEntries(vectorStore, f);
        delete hashStore[f];
    }

    if (changedFiles.length === 0 && deletedFiles.length === 0) {
        ragReady = true;
        return;
    }

    await vscode.window.withProgress(
        {
            location: vscode.ProgressLocation.Notification,
            title: `Ollama Coder: Indexing ${changedFiles.length} file(s) for RAG...`,
            cancellable: false
        },
        async (progress) => {
            let done = 0;
            for (const filePath of changedFiles) {
                let content: string;
                try {
                    content = fs.readFileSync(filePath, 'utf-8');
                } catch {
                    done++;
                    continue;
                }

                removeFileEntries(vectorStore, filePath);

                const chunks = chunkFile(filePath, content);
                if (chunks.length > 0) {
                    try {
                        const vectors = await getEmbeddingsBatch(chunks.map(c => c.text));
                        const newEntries = chunks.map((chunk, i) => ({
                            chunk,
                            vector: vectors[i] || [],
                            imports: extractImports(chunk.text, filePath),
                            exports: extractExports(chunk.text)
                        }));
                        addEntries(vectorStore, newEntries);
                    } catch {
                        // Skip file if embedding fails
                    }
                }

                hashStore[filePath] = computeFileHash(filePath);
                done++;
                progress.report({
                    increment: (1 / changedFiles.length) * 100,
                    message: `${done}/${changedFiles.length}`
                });
            }

            saveVectorStore(cacheDir, vectorStore);
            saveHashStore(cacheDir, hashStore);
        }
    );

    ragReady = true;
}

// ----------------------------------------------------------------
// Query: get relevant context string + source labels for UI
// ----------------------------------------------------------------
export async function getRAGContextWithSources(
    userQuery: string,
    activeFilePath: string
): Promise<{ context: string; sources: string[] }> {
    if (!ragReady || vectorStore.entries.length === 0) {
        return { context: '', sources: [] };
    }

    try {
        const results = await retrieveRelevantChunks(userQuery, vectorStore, activeFilePath);
        if (results.length === 0) return { context: '', sources: [] };

        const baseRoot = workspaceRootPath || path.dirname(cacheDir);
        const sources: string[] = [];
        const contextBlocks = results.map(r => {
            const rel = path.relative(baseRoot, r.chunk.filePath);
            const label = `${rel}:${r.chunk.startLine + 1}-${r.chunk.endLine + 1}`;
            sources.push(label);
            return `// From: ${rel} (lines ${r.chunk.startLine + 1}–${r.chunk.endLine + 1})\n${r.chunk.text}`;
        });

        return {
            context: `\n\nRelevant repository context retrieved by RAG:\n\`\`\`\n${contextBlocks.join('\n\n---\n\n')}\n\`\`\``,
            sources
        };
    } catch {
        return { context: '', sources: [] };
    }
}

export async function getRAGContext(
    userQuery: string,
    activeFilePath: string
): Promise<string> {
    const { context } = await getRAGContextWithSources(userQuery, activeFilePath);
    return context;
}

// ----------------------------------------------------------------
// Re-index a single file after it has been saved
// ----------------------------------------------------------------
export async function reindexFile(filePath: string): Promise<void> {
    if (!ragReady || !cacheDir) return;

    let content: string;
    try {
        content = fs.readFileSync(filePath, 'utf-8');
    } catch {
        return;
    }

    const hashStore = loadHashStore(cacheDir);
    const newHash = computeFileHash(filePath);
    if (hashStore[filePath] === newHash) return;

    removeFileEntries(vectorStore, filePath);
    const chunks = chunkFile(filePath, content);
    if (chunks.length > 0) {
        try {
            const vectors = await getEmbeddingsBatch(chunks.map(c => c.text));
            const newEntries = chunks.map((chunk, i) => ({
                chunk,
                vector: vectors[i] || [],
                imports: extractImports(chunk.text, filePath),
                exports: extractExports(chunk.text)
            }));
            addEntries(vectorStore, newEntries);
        } catch { }
    }

    hashStore[filePath] = newHash;
    saveVectorStore(cacheDir, vectorStore);
    saveHashStore(cacheDir, hashStore);
}
