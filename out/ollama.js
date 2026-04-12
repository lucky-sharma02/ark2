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
    const match = text.match(/\{[\s\S]*\}/);
    if (match) {
        return match[0];
    }
    // Fallback if no robust JSON signature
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
You are an AI code assistant.

CRITICAL RULES:
- Return ONLY valid JSON
- NO markdown
- NO explanations outside JSON

FORMAT:
{
  "action": "write_file" | "no_op",
  "path": "${filePath}",
  "content": "<full updated code>",
  "reason": "<short reason>",
  "preview": "<simple explanation>"
}

RULES:
- Always return FULL updated code in "content"
- If no changes → action = "no_op"
- Keep "preview" short and user-friendly
`;
    }
    const requestBody = JSON.stringify({
        model,
        prompt: userPrompt,
        system: systemPrompt,
        stream: false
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
            timeout: 60000 // ✅ 60 sec timeout (IMPORTANT FIX)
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
                    outputStr = extractJSON(outputStr);
                    // =========================
                    // CHAT MODE
                    // =========================
                    if (mode === "chat") {
                        resolve(outputStr);
                        return;
                    }
                    // =========================
                    // AGENT MODE PARSE SAFELY
                    // =========================
                    try {
                        const result = JSON.parse(outputStr);
                        // Validate structure strictly
                        if (!result ||
                            !result.action ||
                            !result.content ||
                            !result.path) {
                            throw new Error("Invalid JSON structure");
                        }
                        resolve(result);
                    }
                    catch (err) {
                        // =========================
                        // SAFE FALLBACK (IMPORTANT)
                        // =========================
                        resolve({
                            action: "no_op",
                            path: filePath,
                            content: fileContent,
                            reason: "Model returned invalid JSON",
                            preview: outputStr || "No valid output"
                        });
                    }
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