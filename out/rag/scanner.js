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
exports.scanWorkspace = scanWorkspace;
const fs = __importStar(require("fs"));
const path = __importStar(require("path"));
// File extensions considered as source/project files worth indexing
const INDEXABLE_EXTENSIONS = new Set([
    '.ts', '.js', '.tsx', '.jsx',
    '.py', '.java', '.cpp', '.c', '.h', '.cs', '.go', '.rs',
    '.html', '.css',
    '.json', '.md'
]);
// Directory NAMES to skip (exact match on the folder name itself)
const SKIP_DIR_NAMES = new Set([
    'node_modules', '.git', 'out', 'dist', 'build',
    '.rag-cache', '.repoindex',
    '__pycache__', '.venv', 'venv', 'env', '.env',
    'target', 'vendor', 'Lib', 'lib',
    'site-packages', 'dist-packages',
    'Scripts', 'Include', 'share',
    '.mypy_cache', '.pytest_cache', '.tox',
    'coverage', '.nyc_output', 'tmp', 'temp', 'logs', 'log'
]);
// Path SEGMENTS to block — if any part of the path contains these, skip entirely
const SKIP_PATH_SEGMENTS = ['venv', '.venv', 'site-packages', 'dist-packages', 'node_modules'];
// Max file size to index (skip huge auto-generated files — 200 KB)
const MAX_FILE_BYTES = 200 * 1024;
function scanWorkspace(workspaceRoot) {
    const results = [];
    walkDir(workspaceRoot, results, workspaceRoot);
    return results;
}
function isBlockedPath(filePath) {
    // Normalize separators for consistent matching
    const normalized = filePath.replace(/\\/g, '/');
    return SKIP_PATH_SEGMENTS.some(seg => normalized.includes(`/${seg}/`) || normalized.includes(`/${seg}`));
}
function walkDir(dir, results, root) {
    // Block by full path segment check
    if (isBlockedPath(dir))
        return;
    let entries;
    try {
        entries = fs.readdirSync(dir, { withFileTypes: true });
    }
    catch {
        return;
    }
    for (const entry of entries) {
        const fullPath = path.join(dir, entry.name);
        if (entry.isDirectory()) {
            // Skip by exact folder name
            if (!SKIP_DIR_NAMES.has(entry.name)) {
                walkDir(fullPath, results, root);
            }
        }
        else if (entry.isFile()) {
            const ext = path.extname(entry.name).toLowerCase();
            if (!INDEXABLE_EXTENSIONS.has(ext))
                continue;
            // Skip files that are too large (auto-generated, minified, etc.)
            try {
                const stat = fs.statSync(fullPath);
                if (stat.size > MAX_FILE_BYTES)
                    continue;
            }
            catch {
                continue;
            }
            results.push(fullPath);
        }
    }
}
//# sourceMappingURL=scanner.js.map