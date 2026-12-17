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
exports.OLLAMA_PORT = exports.OLLAMA_HOST = void 0;
exports.formatOllamaError = formatOllamaError;
exports.isTrivialPrompt = isTrivialPrompt;
exports.listInstalledModels = listInstalledModels;
exports.generateCode = generateCode;
const http = __importStar(require("http"));
exports.OLLAMA_HOST = '127.0.0.1';
exports.OLLAMA_PORT = 11434;
/**
 * Format Node.js HTTP/AggregateError into a clear user-facing message.
 */
function formatOllamaError(e) {
    const code = e?.code || (Array.isArray(e?.errors) && e.errors[0]?.code) || '';
    const msg = e?.message || (Array.isArray(e?.errors) && e.errors[0]?.message) || '';
    if (code === 'ECONNREFUSED' || msg.includes('ECONNREFUSED')) {
        return `Ollama is not running on ${exports.OLLAMA_HOST}:${exports.OLLAMA_PORT}. Start the Ollama app or run "ollama serve" in a terminal.`;
    }
    return `Cannot connect to Ollama: ${msg || code || 'Unknown connection error'}`;
}
/**
 * Return true for short greetings/acks that do not need file or RAG context.
 */
function isTrivialPrompt(prompt) {
    const cleaned = prompt.trim().toLowerCase().replace(/[!?.]+$/g, '');
    return /^(hi+|hello+|hey+|yo|sup|thanks|thank you|ok|okay|bye|good morning|good evening|good night)$/.test(cleaned);
}
/**
 * List chat/code models installed in local Ollama, sorted smallest-first
 * so 8 GB RAM systems default to the lightest model automatically.
 */
async function listInstalledModels() {
    return new Promise((resolve, reject) => {
        const req = http.request({
            hostname: exports.OLLAMA_HOST,
            port: exports.OLLAMA_PORT,
            path: '/api/tags',
            method: 'GET',
            timeout: 5000
        }, (res) => {
            let data = '';
            res.on('data', chunk => { data += chunk; });
            res.on('end', () => {
                try {
                    if (res.statusCode !== 200) {
                        reject(new Error(`Ollama /api/tags error ${res.statusCode}`));
                        return;
                    }
                    const parsed = JSON.parse(data);
                    const rawModels = parsed.models || [];
                    const chatModels = rawModels
                        .filter(m => {
                        const name = String(m.name || '').toLowerCase();
                        const family = String(m.details?.family || '').toLowerCase();
                        return !name.includes('embed') && !family.includes('bert');
                    })
                        .map(m => ({
                        name: String(m.name),
                        sizeBytes: Number(m.size || 0),
                        parameterSize: String(m.details?.parameter_size || '')
                    }))
                        .sort((a, b) => a.sizeBytes - b.sizeBytes);
                    resolve(chatModels);
                }
                catch (e) {
                    reject(new Error(`Failed to parse model list: ${e.message}`));
                }
            });
        });
        req.on('error', e => reject(new Error(formatOllamaError(e))));
        req.on('timeout', () => {
            req.destroy();
            reject(new Error('Timed out checking installed Ollama models.'));
        });
        req.end();
    });
}
// ------------------------------
// SAFE CODE BLOCK & JSON HELPERS
// ------------------------------
function extractCodeBlock(text) {
    const match = text.match(/```(?:\w+)?\s*\r?\n([\s\S]*?)```/);
    return match ? match[1].trimEnd() : null;
}
function extractSummary(text) {
    const match = text.match(/^SUMMARY:\s*(.+)$/im);
    return match ? match[1].trim() : 'Code updated';
}
function extractJSON(text) {
    const startIdx = text.indexOf('{');
    const endIdx = text.lastIndexOf('}');
    if (startIdx !== -1 && endIdx !== -1 && endIdx > startIdx) {
        return text.substring(startIdx, endIdx + 1);
    }
    let cleaned = text.trim();
    cleaned = cleaned.replace(/```json/g, '');
    cleaned = cleaned.replace(/```/g, '');
    return cleaned.trim();
}
// ------------------------------
// MAIN FUNCTION
// ------------------------------
async function generateCode(model, userPrompt, fileContent, filePath, mode, ragContext = '', onToken) {
    const trivialChat = mode === 'chat' && isTrivialPrompt(userPrompt);
    let systemPrompt = "";
    // =========================
    // CHAT MODE
    // =========================
    if (mode === "chat") {
        systemPrompt = `You are a helpful AI assistant for coding.
- Answer in plain text
- DO NOT return JSON
- Be concise and clear
- If code or repository context is provided, use it to answer accurately`;
    }
    // =========================
    // AGENT MODE
    // =========================
    else {
        systemPrompt = `You are an expert code debugger and refactoring assistant.
Carefully check the code for bugs, runtime errors (like NameError, undefined functions, wrong order, duplicate definitions, syntax errors), and the user's request.
Reply in this EXACT format:
SUMMARY: <short 1-line description of what you fixed>
\`\`\`
<complete corrected file code>
\`\`\`
Only if the code has zero bugs and already satisfies the request, reply:
NO_CHANGES: <short reason>`;
    }
    let finalPrompt = userPrompt;
    if (mode === "agent") {
        finalPrompt = `File: ${filePath}\n\nCurrent Code:\n\`\`\`\n${fileContent}\n\`\`\`${ragContext}\n\nUser Request: ${userPrompt}\n\nFix any bugs/errors and output the complete corrected code:`;
    }
    else if (mode === "chat" && !trivialChat) {
        const parts = [];
        if (fileContent) {
            const fileName = filePath.split(/[\\/]/).pop() || filePath;
            // Cap active file snippet in chat mode to keep prompt eval fast on 8 GB RAM
            const trimmedCode = fileContent.length > 6000 ? fileContent.slice(0, 6000) + '\n// ... (truncated)' : fileContent;
            parts.push(`Currently open file: ${fileName}\n\n\`\`\`\n${trimmedCode}\n\`\`\``);
        }
        if (ragContext) {
            parts.push(ragContext.trim());
        }
        parts.push(`User question: ${userPrompt}`);
        finalPrompt = parts.join('\n\n');
    }
    const useStreaming = mode === 'chat' && typeof onToken === 'function';
    const dynamicNumCtx = finalPrompt.length > 5000 ? 4096 : 2048;
    const requestBody = JSON.stringify({
        model,
        prompt: finalPrompt,
        system: systemPrompt,
        stream: useStreaming,
        keep_alive: "5m",
        options: {
            temperature: mode === "agent" ? 0.1 : 0.2,
            num_ctx: dynamicNumCtx,
            num_predict: trivialChat ? 128 : 1024,
            top_p: 0.9
        }
    });
    return new Promise((resolve, reject) => {
        const req = http.request({
            hostname: exports.OLLAMA_HOST,
            port: exports.OLLAMA_PORT,
            path: '/api/generate',
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Content-Length': Buffer.byteLength(requestBody)
            },
            timeout: 180000
        }, (res) => {
            if (res.statusCode !== 200) {
                let errData = '';
                res.on('data', c => { errData += c; });
                res.on('end', () => {
                    reject(new Error(`Ollama error ${res.statusCode}: ${errData}`));
                });
                return;
            }
            // =========================
            // STREAMING CHAT MODE
            // =========================
            if (useStreaming) {
                let buffer = '';
                let fullText = '';
                res.on('data', (chunk) => {
                    buffer += chunk.toString('utf-8');
                    const lines = buffer.split('\n');
                    buffer = lines.pop() || '';
                    for (const line of lines) {
                        const trimmed = line.trim();
                        if (!trimmed)
                            continue;
                        try {
                            const obj = JSON.parse(trimmed);
                            if (obj.response) {
                                fullText += obj.response;
                                onToken(obj.response);
                            }
                        }
                        catch {
                            // Ignore partial JSON lines
                        }
                    }
                });
                res.on('end', () => {
                    if (buffer.trim()) {
                        try {
                            const obj = JSON.parse(buffer.trim());
                            if (obj.response) {
                                fullText += obj.response;
                                onToken(obj.response);
                            }
                        }
                        catch { }
                    }
                    resolve(fullText.trim() || 'Done');
                });
                return;
            }
            // =========================
            // NON-STREAMING (AGENT / FALLBACK CHAT)
            // =========================
            let data = '';
            res.on('data', (chunk) => { data += chunk; });
            res.on('end', () => {
                try {
                    const jsonResponse = JSON.parse(data);
                    let outputStr = (jsonResponse.response || "").trim();
                    if (mode === "chat") {
                        if (outputStr.startsWith('{') && outputStr.endsWith('}')) {
                            try {
                                const parsed = JSON.parse(outputStr);
                                resolve(parsed.response || parsed.message || parsed.text || outputStr);
                            }
                            catch {
                                resolve(outputStr);
                            }
                        }
                        else {
                            resolve(outputStr);
                        }
                        return;
                    }
                    // AGENT MODE PARSE SAFELY
                    // 1. Check explicit NO_CHANGES
                    const noChangesMatch = outputStr.match(/^NO_CHANGES:\s*(.+)$/im);
                    if (noChangesMatch) {
                        resolve({
                            action: 'no_op',
                            path: filePath,
                            content: fileContent,
                            reason: noChangesMatch[1].trim(),
                            preview: noChangesMatch[1].trim()
                        });
                        return;
                    }
                    // 2. Primary: Extract fenced code block (fast & reliable for small models)
                    const extractedCode = extractCodeBlock(outputStr);
                    if (extractedCode && extractedCode.trim().length > 0) {
                        const summary = extractSummary(outputStr);
                        resolve({
                            action: 'write_file',
                            path: filePath,
                            content: extractedCode,
                            reason: summary,
                            preview: summary
                        });
                        return;
                    }
                    // 3. Fallback: JSON parse (in case model returned JSON)
                    let result;
                    try {
                        const cleanedOutput = extractJSON(outputStr);
                        result = JSON.parse(cleanedOutput);
                    }
                    catch {
                        result = null;
                    }
                    if (result && typeof result === 'object' && result.content) {
                        resolve({
                            action: result.action === "write_file" ? "write_file" : "no_op",
                            path: result.path || filePath,
                            content: result.content,
                            reason: result.reason || "No reason provided",
                            preview: result.preview || "No preview available"
                        });
                        return;
                    }
                    resolve({
                        action: "no_op",
                        path: filePath,
                        content: fileContent,
                        reason: "Model did not return updated code.",
                        preview: outputStr || "No changes returned."
                    });
                }
                catch (e) {
                    reject(new Error(`Parse error: ${e.message}`));
                }
            });
        });
        req.on('error', (e) => {
            reject(new Error(formatOllamaError(e)));
        });
        req.on('timeout', () => {
            req.destroy();
            reject(new Error("Ollama request timed out"));
        });
        req.write(requestBody);
        req.end();
    });
}
//# sourceMappingURL=ollama.js.map