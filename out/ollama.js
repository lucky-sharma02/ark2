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
exports.generateCode = generateCode;
const http = __importStar(require("http"));
// ------------------------------
// SAFE JSON EXTRACTION HELPER
// ------------------------------
function extractJSON(text) {
    // Try to find the first '{' and the last '}'
    const startIdx = text.indexOf('{');
    const endIdx = text.lastIndexOf('}');
    if (startIdx !== -1 && endIdx !== -1 && endIdx > startIdx) {
        return text.substring(startIdx, endIdx + 1);
    }
    // Fallback if no JSON-like characters found
    let cleaned = text.trim();
    cleaned = cleaned.replace(/```json/g, '');
    cleaned = cleaned.replace(/```/g, '');
    return cleaned.trim();
}
// ------------------------------
// MAIN FUNCTION
// ------------------------------
async function generateCode(model, userPrompt, fileContent, filePath, mode) {
    let systemPrompt = "";
    // =========================
    // CHAT MODE
    // =========================
    if (mode === "chat") {
        systemPrompt = `
You are a helpful AI assistant.

- Answer in simple plain text
- DO NOT return JSON
- Be concise and clear
`;
    }
    // =========================
    // AGENT MODE
    // =========================
    else {
        systemPrompt = `
You are an AI code assistant. Your goal is to provide code updates in a STRICT JSON format.

CRITICAL RULES:
1. Return ONLY a valid JSON object.
2. The "content" field MUST contain the FULL, COMPLETE, and UNTRUNCATED updated code of the file.
3. The "content" field MUST be a RAW code string. 
   - DO NOT wrap the code in markdown (no \`\`\` or \`\`\`json).
   - DO NOT wrap the code in additional curly braces { } unless they are part of the original code.
4. Keep ALL existing logic and imports unless explicitly asked to change them.
5. Ensure the response is a valid JSON string (properly handle quotes and newlines).

REQUIRED STRUCTURE:
{
  "action": "write_file",
  "path": "${filePath}",
  "content": "<full updated code>",
  "reason": "<short explanation>",
  "preview": "<user-friendly summary>"
}

If no changes are needed, return "action": "no_op".
`;
    }
    const requestBody = JSON.stringify({
        model,
        prompt: userPrompt,
        system: systemPrompt,
        stream: false,
        format: mode === "agent" ? "json" : undefined // ✅ ONLY FORCE JSON IN AGENT MODE
    });
    return new Promise((resolve, reject) => {
        const req = http.request({
            hostname: 'localhost',
            port: 11434,
            path: '/api/generate',
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Content-Length': Buffer.byteLength(requestBody)
            },
            timeout: 60000 // ✅ 60 sec timeout
        }, (res) => {
            let data = '';
            res.on('data', (chunk) => {
                data += chunk;
            });
            res.on('end', () => {
                try {
                    if (res.statusCode !== 200) {
                        reject(new Error(`Ollama error ${res.statusCode}: ${data}`));
                        return;
                    }
                    const jsonResponse = JSON.parse(data);
                    let outputStr = (jsonResponse.response || "").trim();
                    // =========================
                    // CHAT MODE (with Sanitization)
                    // =========================
                    if (mode === "chat") {
                        // If model accidentally returns JSON in chat mode, extract the text
                        if (outputStr.startsWith('{') && outputStr.endsWith('}')) {
                            try {
                                const parsed = JSON.parse(outputStr);
                                resolve(parsed.response || parsed.message || parsed.text || outputStr);
                            }
                            catch {
                                resolve(outputStr); // Return raw if parse fails
                            }
                        }
                        else {
                            resolve(outputStr);
                        }
                        return;
                    }
                    // =========================
                    // AGENT MODE PARSE SAFELY
                    // =========================
                    let result;
                    try {
                        // First attempt: Standard parse
                        const cleanedOutput = extractJSON(outputStr);
                        result = JSON.parse(cleanedOutput);
                    }
                    catch (primaryError) {
                        console.error("Primary JSON parse failed, attempting defensive correction...", primaryError);
                        try {
                            // Defensive: Try to fix unescaped newlines in "content" field
                            let corrected = outputStr;
                            const contentMatch = corrected.match(/"content":\s*"([\s\S]*?)"\s*(?:,|\})/);
                            if (contentMatch) {
                                const rawCode = contentMatch[1];
                                if (rawCode.includes('\n')) {
                                    const escapedCode = rawCode.replace(/\n/g, '\\n').replace(/\r/g, '\\r');
                                    corrected = corrected.replace(rawCode, escapedCode);
                                }
                            }
                            result = JSON.parse(extractJSON(corrected));
                        }
                        catch (secondaryError) {
                            // Ultimate Fallback: Create a valid "no_op" response
                            result = {
                                action: "no_op",
                                path: filePath,
                                content: fileContent,
                                reason: "Model output was malformed and could not be recovered.",
                                preview: "Error: The AI model returned an invalid response format."
                            };
                        }
                    }
                    // Final validation of structure
                    if (!result || typeof result !== 'object') {
                        result = { action: "no_op", path: filePath, content: fileContent, reason: "Invalid object returned", preview: "Error" };
                    }
                    // Ensure missing fields don't cause UI crashes
                    resolve({
                        action: result.action === "write_file" ? "write_file" : "no_op",
                        path: result.path || filePath,
                        content: result.content || fileContent,
                        reason: result.reason || "No reason provided",
                        preview: result.preview || "No preview available"
                    });
                }
                catch (e) {
                    reject(new Error(`Parse error: ${e.message}`));
                }
            });
        });
        // =========================
        // REQUEST ERROR HANDLING
        // =========================
        req.on('error', (e) => {
            reject(new Error(`Cannot connect to Ollama: ${e.message}`));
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