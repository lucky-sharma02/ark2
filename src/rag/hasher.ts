import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';

const HASH_FILE_NAME = 'hashes.json';

export function computeFileHash(filePath: string): string {
    const content = fs.readFileSync(filePath, 'utf-8');
    return crypto.createHash('sha256').update(content).digest('hex');
}

export function loadHashStore(cacheDir: string): Record<string, string> {
    const hashFile = path.join(cacheDir, HASH_FILE_NAME);
    if (!fs.existsSync(hashFile)) return {};
    try {
        return JSON.parse(fs.readFileSync(hashFile, 'utf-8'));
    } catch {
        return {};
    }
}

export function saveHashStore(cacheDir: string, store: Record<string, string>): void {
    const hashFile = path.join(cacheDir, HASH_FILE_NAME);
    fs.writeFileSync(hashFile, JSON.stringify(store, null, 2), 'utf-8');
}

export function getChangedFiles(
    filePaths: string[],
    hashStore: Record<string, string>
): string[] {
    return filePaths.filter(fp => {
        try {
            const current = computeFileHash(fp);
            return current !== hashStore[fp];
        } catch {
            return false;
        }
    });
}

