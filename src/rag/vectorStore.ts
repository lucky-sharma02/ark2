import * as fs from 'fs';
import * as path from 'path';
import { Chunk } from './chunker';

export interface VectorEntry {
    chunk: Chunk;
    vector: number[];
    imports: string[];   // resolved file paths this chunk imports
    exports: string[];   // names this chunk exports
}

export interface VectorStore {
    entries: VectorEntry[];
}

const STORE_FILE = 'vectors.json';
const RESOLVE_EXTENSIONS = ['.ts', '.tsx', '.js', '.jsx', '.py', '.json'];

/**
 * Resolve a relative module path (e.g. "./ollama") to an actual file on disk
 * (e.g. ".../src/ollama.ts") so dependency matching works accurately.
 */
function resolveImportPath(baseDir: string, mod: string): string {
    const raw = path.resolve(baseDir, mod);
    if (fs.existsSync(raw) && fs.statSync(raw).isFile()) {
        return raw;
    }
    for (const ext of RESOLVE_EXTENSIONS) {
        const withExt = raw + ext;
        if (fs.existsSync(withExt)) return withExt;
    }
    for (const ext of ['.ts', '.tsx', '.js', '.jsx']) {
        const indexFile = path.join(raw, `index${ext}`);
        if (fs.existsSync(indexFile)) return indexFile;
    }
    return raw;
}

// ----------------------------------------------------------------
// Dependency Extraction (JS/TS + Python, regex-based)
// ----------------------------------------------------------------
export function extractImports(text: string, filePath: string): string[] {
    const dir = path.dirname(filePath);
    const results = new Set<string>();

    // JS / TS: import ... from '...' or require('...')
    const jsPattern = /(?:import|require)\s*(?:.*?\s+from\s+)?['"]([^'"]+)['"]/g;
    let match: RegExpExecArray | null;
    while ((match = jsPattern.exec(text)) !== null) {
        const mod = match[1];
        if (mod.startsWith('.')) {
            results.add(resolveImportPath(dir, mod));
        }
    }

    // Python: from local_mod import ... or import local_mod
    if (filePath.endsWith('.py')) {
        const pyPattern = /^\s*(?:from\s+([.\w]+)\s+import|import\s+([\w]+))/gm;
        while ((match = pyPattern.exec(text)) !== null) {
            const mod = (match[1] || match[2] || '').trim();
            if (!mod) continue;
            const rel = mod.replace(/^\.+/, '').replace(/\./g, '/');
            if (rel) {
                const candidate = path.resolve(dir, `${rel}.py`);
                if (fs.existsSync(candidate)) {
                    results.add(candidate);
                }
            }
        }
    }

    return Array.from(results);
}

export function extractExports(text: string): string[] {
    const exportPattern = /(?:export\s+(?:async\s+)?(?:function|class|const|let|var|type|interface|enum)|def|class)\s+(\w+)/g;
    const results: string[] = [];
    let match: RegExpExecArray | null;
    while ((match = exportPattern.exec(text)) !== null) {
        results.push(match[1]);
    }
    return results;
}

// ----------------------------------------------------------------
// Persistence: Load / Save
// ----------------------------------------------------------------
export function loadVectorStore(cacheDir: string): VectorStore {
    const storeFile = path.join(cacheDir, STORE_FILE);
    if (!fs.existsSync(storeFile)) return { entries: [] };
    try {
        const raw = fs.readFileSync(storeFile, 'utf-8');
        return JSON.parse(raw) as VectorStore;
    } catch {
        return { entries: [] };
    }
}

export function saveVectorStore(cacheDir: string, store: VectorStore): void {
    const storeFile = path.join(cacheDir, STORE_FILE);
    fs.writeFileSync(storeFile, JSON.stringify(store), 'utf-8');
}

// ----------------------------------------------------------------
// Incremental Update: remove entries for a file, add new ones
// ----------------------------------------------------------------
export function removeFileEntries(store: VectorStore, filePath: string): void {
    store.entries = store.entries.filter(e => e.chunk.filePath !== filePath);
}

export function addEntries(store: VectorStore, newEntries: VectorEntry[]): void {
    store.entries.push(...newEntries);
}
