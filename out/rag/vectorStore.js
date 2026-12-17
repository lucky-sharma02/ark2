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
exports.extractImports = extractImports;
exports.extractExports = extractExports;
exports.loadVectorStore = loadVectorStore;
exports.saveVectorStore = saveVectorStore;
exports.removeFileEntries = removeFileEntries;
exports.addEntries = addEntries;
const fs = __importStar(require("fs"));
const path = __importStar(require("path"));
const STORE_FILE = 'vectors.json';
const RESOLVE_EXTENSIONS = ['.ts', '.tsx', '.js', '.jsx', '.py', '.json'];
/**
 * Resolve a relative module path (e.g. "./ollama") to an actual file on disk
 * (e.g. ".../src/ollama.ts") so dependency matching works accurately.
 */
function resolveImportPath(baseDir, mod) {
    const raw = path.resolve(baseDir, mod);
    if (fs.existsSync(raw) && fs.statSync(raw).isFile()) {
        return raw;
    }
    for (const ext of RESOLVE_EXTENSIONS) {
        const withExt = raw + ext;
        if (fs.existsSync(withExt))
            return withExt;
    }
    for (const ext of ['.ts', '.tsx', '.js', '.jsx']) {
        const indexFile = path.join(raw, `index${ext}`);
        if (fs.existsSync(indexFile))
            return indexFile;
    }
    return raw;
}
// ----------------------------------------------------------------
// Dependency Extraction (JS/TS + Python, regex-based)
// ----------------------------------------------------------------
function extractImports(text, filePath) {
    const dir = path.dirname(filePath);
    const results = new Set();
    // JS / TS: import ... from '...' or require('...')
    const jsPattern = /(?:import|require)\s*(?:.*?\s+from\s+)?['"]([^'"]+)['"]/g;
    let match;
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
            if (!mod)
                continue;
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
function extractExports(text) {
    const exportPattern = /(?:export\s+(?:async\s+)?(?:function|class|const|let|var|type|interface|enum)|def|class)\s+(\w+)/g;
    const results = [];
    let match;
    while ((match = exportPattern.exec(text)) !== null) {
        results.push(match[1]);
    }
    return results;
}
// ----------------------------------------------------------------
// Persistence: Load / Save
// ----------------------------------------------------------------
function loadVectorStore(cacheDir) {
    const storeFile = path.join(cacheDir, STORE_FILE);
    if (!fs.existsSync(storeFile))
        return { entries: [] };
    try {
        const raw = fs.readFileSync(storeFile, 'utf-8');
        return JSON.parse(raw);
    }
    catch {
        return { entries: [] };
    }
}
function saveVectorStore(cacheDir, store) {
    const storeFile = path.join(cacheDir, STORE_FILE);
    fs.writeFileSync(storeFile, JSON.stringify(store), 'utf-8');
}
// ----------------------------------------------------------------
// Incremental Update: remove entries for a file, add new ones
// ----------------------------------------------------------------
function removeFileEntries(store, filePath) {
    store.entries = store.entries.filter(e => e.chunk.filePath !== filePath);
}
function addEntries(store, newEntries) {
    store.entries.push(...newEntries);
}
//# sourceMappingURL=vectorStore.js.map