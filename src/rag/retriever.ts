import { VectorStore } from './vectorStore';
import { cosineSimilarity, getEmbedding } from './embedder';
import { Chunk } from './chunker';

const TOP_K = 2;

// Weights for hybrid ranking (sum = 1.0)
const W_SEMANTIC   = 0.70;
const W_DEPENDENCY = 0.20;
const W_ACTIVE     = 0.10;

export interface RetrievedChunk {
    chunk: Chunk;
    score: number;
}

/**
 * Fast lexical fallback if embedding model is unavailable or low on RAM.
 */
function keywordSimilarity(query: string, text: string): number {
    const tokens = query
        .toLowerCase()
        .split(/[^a-z0-9_]+/)
        .filter(t => t.length >= 3);
    if (tokens.length === 0) return 0;

    const hay = text.toLowerCase();
    let hits = 0;
    for (const tok of tokens) {
        if (hay.includes(tok)) hits++;
    }
    return hits / tokens.length;
}

export async function retrieveRelevantChunks(
    query: string,
    store: VectorStore,
    activeFilePath: string
): Promise<RetrievedChunk[]> {
    if (store.entries.length === 0) return [];

    // Try semantic embedding first; fall back to keyword matching if Ollama/embedder is busy
    let queryVector: number[] | null = null;
    try {
        queryVector = await getEmbedding(query);
    } catch {
        queryVector = null;
    }

    const normActivePath = activeFilePath ? activeFilePath.replace(/\\/g, '/').toLowerCase() : '';

    // Build dependency set from active file entries
    const activeImports = new Set<string>();
    if (normActivePath) {
        for (const entry of store.entries) {
            const normEntryPath = entry.chunk.filePath.replace(/\\/g, '/').toLowerCase();
            if (normEntryPath === normActivePath) {
                entry.imports.forEach(imp => activeImports.add(imp.replace(/\\/g, '/').toLowerCase()));
            }
        }
    }

    // Exclude active file chunks when the full active file is already in the prompt
    const candidates = normActivePath
        ? store.entries.filter(e => e.chunk.filePath.replace(/\\/g, '/').toLowerCase() !== normActivePath)
        : store.entries;

    if (candidates.length === 0) return [];

    const scored = candidates.map(entry => {
        const normEntryPath = entry.chunk.filePath.replace(/\\/g, '/').toLowerCase();

        const semanticScore = queryVector
            ? Math.max(0, cosineSimilarity(queryVector, entry.vector))
            : keywordSimilarity(query, entry.chunk.text);

        const depScore = activeImports.has(normEntryPath) ? 1.0 : 0.0;
        const activeScore = normEntryPath === normActivePath ? 1.0 : 0.0;

        const combined =
            W_SEMANTIC   * semanticScore +
            W_DEPENDENCY * depScore      +
            W_ACTIVE     * activeScore;

        return { chunk: entry.chunk, score: combined };
    });

    scored.sort((a, b) => b.score - a.score);
    const threshold = queryVector ? 0.25 : 0.15;
    return scored.slice(0, TOP_K).filter(r => r.score >= threshold);
}
