import * as fs from 'fs';
import * as path from 'path';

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

export function scanWorkspace(workspaceRoot: string): string[] {
    const results: string[] = [];
    walkDir(workspaceRoot, results, workspaceRoot);
    return results;
}

function isBlockedPath(filePath: string): boolean {
    // Normalize separators for consistent matching
    const normalized = filePath.replace(/\\/g, '/');
    return SKIP_PATH_SEGMENTS.some(seg => normalized.includes(`/${seg}/`) || normalized.includes(`/${seg}`));
}

function walkDir(dir: string, results: string[], root: string): void {
    // Block by full path segment check
    if (isBlockedPath(dir)) return;

    let entries: fs.Dirent[];
    try {
        entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
        return;
    }

    for (const entry of entries) {
        const fullPath = path.join(dir, entry.name);

        if (entry.isDirectory()) {
            // Skip by exact folder name
            if (!SKIP_DIR_NAMES.has(entry.name)) {
                walkDir(fullPath, results, root);
            }
        } else if (entry.isFile()) {
            const ext = path.extname(entry.name).toLowerCase();
            if (!INDEXABLE_EXTENSIONS.has(ext)) continue;

            // Skip files that are too large (auto-generated, minified, etc.)
            try {
                const stat = fs.statSync(fullPath);
                if (stat.size > MAX_FILE_BYTES) continue;
            } catch {
                continue;
            }

            results.push(fullPath);
        }
    }
}

