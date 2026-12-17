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
exports.getEmbedding = getEmbedding;
exports.getEmbeddingsBatch = getEmbeddingsBatch;
exports.checkEmbeddingModelAvailable = checkEmbeddingModelAvailable;
exports.cosineSimilarity = cosineSimilarity;
const http = __importStar(require("http"));
const OLLAMA_HOST = '127.0.0.1';
const OLLAMA_PORT = 11434;
const EMBED_MODEL = 'nomic-embed-text';
const EMBED_KEEP_ALIVE = '30s'; // Release RAM quickly on 8 GB systems
async function getEmbedding(text) {
    const body = JSON.stringify({
        model: EMBED_MODEL,
        prompt: text,
        keep_alive: EMBED_KEEP_ALIVE
    });
    return new Promise((resolve, reject) => {
        const req = http.request({
            hostname: OLLAMA_HOST,
            port: OLLAMA_PORT,
            path: '/api/embeddings',
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Content-Length': Buffer.byteLength(body)
            },
            timeout: 30000
        }, (res) => {
            let data = '';
            res.on('data', chunk => { data += chunk; });
            res.on('end', () => {
                try {
                    if (res.statusCode !== 200) {
                        reject(new Error(`Embedding error ${res.statusCode}: ${data}`));
                        return;
                    }
                    const parsed = JSON.parse(data);
                    if (!parsed.embedding || !Array.isArray(parsed.embedding)) {
                        reject(new Error('No embedding array in Ollama response'));
                        return;
                    }
                    resolve(parsed.embedding);
                }
                catch (e) {
                    reject(new Error(`Embedding parse error: ${e.message}`));
                }
            });
        });
        req.on('error', e => reject(new Error(`Embedding connect error: ${e.message || e.code || 'unknown'}`)));
        req.on('timeout', () => { req.destroy(); reject(new Error('Embedding request timed out')); });
        req.write(body);
        req.end();
    });
}
/**
 * Batch-embed multiple chunks in one HTTP call using Ollama /api/embed.
 * Falls back to sequential /api/embeddings if /api/embed is unavailable.
 */
async function getEmbeddingsBatch(texts) {
    if (texts.length === 0)
        return [];
    if (texts.length === 1)
        return [await getEmbedding(texts[0])];
    const body = JSON.stringify({
        model: EMBED_MODEL,
        input: texts,
        keep_alive: EMBED_KEEP_ALIVE
    });
    try {
        return await new Promise((resolve, reject) => {
            const req = http.request({
                hostname: OLLAMA_HOST,
                port: OLLAMA_PORT,
                path: '/api/embed',
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Content-Length': Buffer.byteLength(body)
                },
                timeout: 60000
            }, (res) => {
                let data = '';
                res.on('data', chunk => { data += chunk; });
                res.on('end', () => {
                    try {
                        if (res.statusCode !== 200) {
                            reject(new Error(`Batch embed status ${res.statusCode}`));
                            return;
                        }
                        const parsed = JSON.parse(data);
                        if (!Array.isArray(parsed.embeddings) || parsed.embeddings.length !== texts.length) {
                            reject(new Error('Invalid batch embeddings response'));
                            return;
                        }
                        resolve(parsed.embeddings);
                    }
                    catch (e) {
                        reject(e);
                    }
                });
            });
            req.on('error', e => reject(e));
            req.on('timeout', () => { req.destroy(); reject(new Error('Batch embed timed out')); });
            req.write(body);
            req.end();
        });
    }
    catch {
        // Fallback for older Ollama versions
        const results = [];
        for (const t of texts) {
            results.push(await getEmbedding(t));
        }
        return results;
    }
}
async function checkEmbeddingModelAvailable() {
    return new Promise(resolve => {
        const req = http.request({ hostname: OLLAMA_HOST, port: OLLAMA_PORT, path: '/api/tags', method: 'GET', timeout: 5000 }, (res) => {
            let data = '';
            res.on('data', c => { data += c; });
            res.on('end', () => {
                try {
                    const parsed = JSON.parse(data);
                    const models = parsed.models || [];
                    resolve(models.some(m => m.name.startsWith('nomic-embed-text')));
                }
                catch {
                    resolve(false);
                }
            });
        });
        req.on('error', () => resolve(false));
        req.on('timeout', () => { req.destroy(); resolve(false); });
        req.end();
    });
}
function cosineSimilarity(a, b) {
    if (a.length !== b.length || a.length === 0)
        return 0;
    let dot = 0, magA = 0, magB = 0;
    for (let i = 0; i < a.length; i++) {
        dot += a[i] * b[i];
        magA += a[i] * a[i];
        magB += b[i] * b[i];
    }
    const denom = Math.sqrt(magA) * Math.sqrt(magB);
    return denom === 0 ? 0 : dot / denom;
}
//# sourceMappingURL=embedder.js.map