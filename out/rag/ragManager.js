"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.getRAGStatus = getRAGStatus;
exports.initRAG = initRAG;
exports.getRAGContextWithSources = getRAGContextWithSources;
exports.getRAGContext = getRAGContext;
exports.reindexFile = reindexFile;
const fs = __importStar(require("fs"));
const path = __importStar(require("path"));
const vscode = __importStar(require("vscode"));
const scanner_1 = require("./scanner");
const chunker_1 = require("./chunker");
const hasher_1 = require("./hasher");
const embedder_1 = require("./embedder");
const vectorStore_1 = require("./vectorStore");
const retriever_1 = require("./retriever");
const CACHE_DIR_NAME = '.rag-cache';
let vectorStore = { entries: [] };
let cacheDir = '';
let workspaceRootPath = '';
let ragReady = false;
function getRAGStatus() {
    return { ready: ragReady, chunkCount: vectorStore.entries.length };
}
// ----------------------------------------------------------------
// Initialise RAG for the current workspace
// ----------------------------------------------------------------
async function initRAG(workspaceRoot) {
    ragReady = false;
    workspaceRootPath = workspaceRoot;
    cacheDir = path.join(workspaceRoot, CACHE_DIR_NAME);
    if (!fs.existsSync(cacheDir)) {
        fs.mkdirSync(cacheDir, { recursive: true });
    }
    // Load persisted store and hashes immediately so keyword fallback works even if Ollama isn't up yet
    vectorStore = (0, vectorStore_1.loadVectorStore)(cacheDir);
    const hashStore = (0, hasher_1.loadHashStore)(cacheDir);
    const available = await (0, embedder_1.checkEmbeddingModelAvailable)();
    if (!available) {
        if (vectorStore.entries.length > 0) {
            ragReady = true; // Cached vectors / keyword fallback still usable
        }
        vscode.window.showWarningMessage('Ollama Coder RAG: "nomic-embed-text" not detected (or Ollama is stopped). ' +
            'Start Ollama & run `ollama pull nomic-embed-text` for full semantic search.');
        return;
    }
    const allFiles = (0, scanner_1.scanWorkspace)(workspaceRoot);
    // Wipe stale bloated index if hash store far exceeds scanned files
    const storedCount = Object.keys(hashStore).length;
    if (storedCount > Math.max(allFiles.length * 3, 20)) {
        vectorStore = { entries: [] };
        Object.keys(hashStore).forEach(k => delete hashStore[k]);
        (0, vectorStore_1.saveVectorStore)(cacheDir, vectorStore);
        (0, hasher_1.saveHashStore)(cacheDir, hashStore);
    }
    const changedFiles = (0, hasher_1.getChangedFiles)(allFiles, hashStore);
    const allFileSet = new Set(allFiles);
    const deletedFiles = Object.keys(hashStore).filter(f => !allFileSet.has(f));
    for (const f of deletedFiles) {
        (0, vectorStore_1.removeFileEntries)(vectorStore, f);
        delete hashStore[f];
    }
    if (changedFiles.length === 0 && deletedFiles.length === 0) {
        ragReady = true;
        return;
    }
    await vscode.window.withProgress({
        location: vscode.ProgressLocation.Notification,
        title: `Ollama Coder: Indexing ${changedFiles.length} file(s) for RAG...`,
        cancellable: false
    }, async (progress) => {
        let done = 0;
        for (const filePath of changedFiles) {
            let content;
            try {
                content = fs.readFileSync(filePath, 'utf-8');
            }
            catch {
                done++;
                continue;
            }
            (0, vectorStore_1.removeFileEntries)(vectorStore, filePath);
            const chunks = (0, chunker_1.chunkFile)(filePath, content);
            if (chunks.length > 0) {
                try {
                    const vectors = await (0, embedder_1.getEmbeddingsBatch)(chunks.map(c => c.text));
                    const newEntries = chunks.map((chunk, i) => ({
                        chunk,
                        vector: vectors[i] || [],
                        imports: (0, vectorStore_1.extractImports)(chunk.text, filePath),
                        exports: (0, vectorStore_1.extractExports)(chunk.text)
                    }));
                    (0, vectorStore_1.addEntries)(vectorStore, newEntries);
                }
                catch {
                    // Skip file if embedding fails
                }
            }
            hashStore[filePath] = (0, hasher_1.computeFileHash)(filePath);
            done++;
            progress.report({
                increment: (1 / changedFiles.length) * 100,
                message: `${done}/${changedFiles.length}`
            });
        }
        (0, vectorStore_1.saveVectorStore)(cacheDir, vectorStore);
        (0, hasher_1.saveHashStore)(cacheDir, hashStore);
    });
    ragReady = true;
}
// ----------------------------------------------------------------
// Query: get relevant context string + source labels for UI
// ----------------------------------------------------------------
async function getRAGContextWithSources(userQuery, activeFilePath) {
    if (!ragReady || vectorStore.entries.length === 0) {
        return { context: '', sources: [] };
    }
    try {
        const results = await (0, retriever_1.retrieveRelevantChunks)(userQuery, vectorStore, activeFilePath);
        if (results.length === 0)
            return { context: '', sources: [] };
        const baseRoot = workspaceRootPath || path.dirname(cacheDir);
        const sources = [];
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
    }
    catch {
        return { context: '', sources: [] };
    }
}
async function getRAGContext(userQuery, activeFilePath) {
    const { context } = await getRAGContextWithSources(userQuery, activeFilePath);
    return context;
}
// ----------------------------------------------------------------
// Re-index a single file after it has been saved
// ----------------------------------------------------------------
async function reindexFile(filePath) {
    if (!ragReady || !cacheDir)
        return;
    let content;
    try {
        content = fs.readFileSync(filePath, 'utf-8');
    }
    catch {
        return;
    }
    const hashStore = (0, hasher_1.loadHashStore)(cacheDir);
    const newHash = (0, hasher_1.computeFileHash)(filePath);
    if (hashStore[filePath] === newHash)
        return;
    (0, vectorStore_1.removeFileEntries)(vectorStore, filePath);
    const chunks = (0, chunker_1.chunkFile)(filePath, content);
    if (chunks.length > 0) {
        try {
            const vectors = await (0, embedder_1.getEmbeddingsBatch)(chunks.map(c => c.text));
            const newEntries = chunks.map((chunk, i) => ({
                chunk,
                vector: vectors[i] || [],
                imports: (0, vectorStore_1.extractImports)(chunk.text, filePath),
                exports: (0, vectorStore_1.extractExports)(chunk.text)
            }));
            (0, vectorStore_1.addEntries)(vectorStore, newEntries);
        }
        catch { }
    }
    hashStore[filePath] = newHash;
    (0, vectorStore_1.saveVectorStore)(cacheDir, vectorStore);
    (0, hasher_1.saveHashStore)(cacheDir, hashStore);
}
//# sourceMappingURL=ragManager.js.map