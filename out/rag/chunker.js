"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.chunkFile = chunkFile;
const CHUNK_SIZE = 40; // lines per chunk
const CHUNK_OVERLAP = 10; // overlap lines between consecutive chunks
function chunkFile(filePath, content) {
    const lines = content.split('\n');
    const chunks = [];
    if (lines.length === 0)
        return chunks;
    let start = 0;
    while (start < lines.length) {
        const end = Math.min(start + CHUNK_SIZE - 1, lines.length - 1);
        const text = lines.slice(start, end + 1).join('\n');
        chunks.push({ filePath, startLine: start, endLine: end, text });
        if (end >= lines.length - 1)
            break;
        start = end - CHUNK_OVERLAP + 1; // slide forward with overlap
    }
    return chunks;
}
//# sourceMappingURL=chunker.js.map