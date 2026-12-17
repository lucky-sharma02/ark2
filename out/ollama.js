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
function stripThinkTags(text) {
    return text.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
}
function extractCodeBlock(text) {
    // Match fenced code block with or without language tag and optional whitespace
    const match = text.match(/```(?:[a-zA-Z0-9_+-]*)[ \t]*\r?\n?([\s\S]*?)```/);
    if (match && match[1].trim().length > 0) {
        return match[1].trim();
    }
    return null;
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
async function generateCode(model, userPrompt, fileContent, filePath, mode, ragContext = '', onToken, signal) {
    const trivialChat = mode === 'chat' && isTrivialPrompt(userPrompt);
    let systemPrompt = "";
    // =========================
    // CHAT MODE
    // =========================
    if (mode === "chat") {
        systemPrompt = `You are a concise AI coding assistant.
- Answer in plain text, briefly (3-5 sentences unless code is asked).
- DO NOT return JSON.`;
    }
    // =========================
    // AGENT MODE
    // =========================
    else {
        systemPrompt = `You are a strict code editor.
Fix any bugs or apply the requested edit to the code.
Output ONLY the complete updated file inside a single \`\`\` code block.
Do NOT write explanations or summaries outside the code block.`;
    }
    let finalPrompt = userPrompt;
    if (mode === "agent") {
        finalPrompt = `File: ${filePath}\n\nCode:\n\`\`\`\n${fileContent}\n\`\`\`${ragContext}\n\nTask: ${userPrompt}\n\nReturn ONLY the complete updated code inside \`\`\`:`;
    }
    else if (mode === "chat" && !trivialChat) {
        const parts = [];
        if (fileContent) {
            const fileName = filePath.split(/[\\/]/).pop() || filePath;
            const trimmedCode = fileContent.length > 4000 ? fileContent.slice(0, 4000) + '\n// ... (truncated)' : fileContent;
            parts.push(`Open file: ${fileName}\n\`\`\`\n${trimmedCode}\n\`\`\``);
        }
        if (ragContext) {
            parts.push(ragContext.trim());
        }
        parts.push(`Question: ${userPrompt}`);
        finalPrompt = parts.join('\n\n');
    }
    // Always stream HTTP response from Ollama so socket never idles out on slow CPUs
    const useStreaming = true;
    const dynamicNumCtx = finalPrompt.length > 3500 ? 2048 : 1024;
    const maxTokens = trivialChat ? 80 : (mode === 'agent' ? 768 : 512);
    const requestBody = JSON.stringify({
        model,
        prompt: finalPrompt,
        system: systemPrompt,
        stream: useStreaming,
        keep_alive: "5m",
        options: {
            temperature: mode === "agent" ? 0.1 : 0.2,
            num_ctx: dynamicNumCtx,
            num_predict: maxTokens,
            top_p: 0.9
        }
    });
    return new Promise((resolve, reject) => {
        if (signal?.aborted) {
            reject(new Error('Generation stopped by user.'));
            return;
        }
        let settled = false;
        const finishResolve = (val) => {
            if (settled)
                return;
            settled = true;
            signal?.removeEventListener('abort', onAbort);
            resolve(val);
        };
        const finishReject = (err) => {
            if (settled)
                return;
            settled = true;
            signal?.removeEventListener('abort', onAbort);
            reject(err);
        };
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
                    finishReject(new Error(`Ollama error ${res.statusCode}: ${errData}`));
                });
                return;
            }
            // =========================
            // STREAMING RESPONSE (CHAT + AGENT)
            // =========================
            let buffer = '';
            let fullText = '';
            const parseAndFinish = () => {
                const outputStr = stripThinkTags(fullText.trim());
                if (mode === "chat") {
                    if (outputStr.startsWith('{') && outputStr.endsWith('}')) {
                        try {
                            const parsed = JSON.parse(outputStr);
                            finishResolve(parsed.response || parsed.message || parsed.text || outputStr);
                            return;
                        }
                        catch { }
                    }
                    finishResolve(outputStr || 'Done');
                    return;
                }
                // AGENT MODE PARSE
                const extractedCode = extractCodeBlock(outputStr);
                if (extractedCode) {
                    finishResolve({
                        action: 'write_file',
                        path: filePath,
                        content: extractedCode,
                        reason: 'Updated code generated',
                        preview: 'Updated code ready for review'
                    });
                    return;
                }
                // Fallback: JSON parse
                let result = null;
                try {
                    result = JSON.parse(extractJSON(outputStr));
                }
                catch { }
                if (result && typeof result === 'object' && result.content) {
                    finishResolve({
                        action: result.action === "write_file" ? "write_file" : "no_op",
                        path: result.path || filePath,
                        content: result.content,
                        reason: result.reason || "Updated code generated",
                        preview: result.preview || "Updated code ready for review"
                    });
                    return;
                }
                finishResolve({
                    action: "no_op",
                    path: filePath,
                    content: fileContent,
                    reason: "Model did not return a code block.",
                    preview: "Model replied with text instead of code. Please try again or pick a coding model."
                });
            };
            res.on('data', (chunk) => {
                if (signal?.aborted)
                    return;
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
                            if (mode === 'chat' && typeof onToken === 'function') {
                                onToken(obj.response);
                            }
                        }
                    }
                    catch { }
                }
            });
            res.on('end', () => {
                if (signal?.aborted) {
                    finishReject(new Error('Generation stopped by user.'));
                    return;
                }
                if (buffer.trim()) {
                    try {
                        const obj = JSON.parse(buffer.trim());
                        if (obj.response) {
                            fullText += obj.response;
                            if (mode === 'chat' && typeof onToken === 'function') {
                                onToken(obj.response);
                            }
                        }
                    }
                    catch { }
                }
                parseAndFinish();
            });
            res.on('close', () => {
                if (signal?.aborted) {
                    finishReject(new Error('Generation stopped by user.'));
                }
            });
        });
        const onAbort = () => {
            req.destroy();
            finishReject(new Error('Generation stopped by user.'));
        };
        signal?.addEventListener('abort', onAbort, { once: true });
        req.on('error', (e) => {
            if (signal?.aborted) {
                finishReject(new Error('Generation stopped by user.'));
            }
            else {
                finishReject(new Error(formatOllamaError(e)));
            }
        });
        req.on('timeout', () => {
            req.destroy();
            finishReject(new Error("Ollama request timed out"));
        });
        req.write(requestBody);
        req.end();
    });
}
//# sourceMappingURL=ollama.js.map