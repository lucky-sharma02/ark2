import * as http from 'http';

export interface OllamaResponse {
    action: 'write_file' | 'no_op';
    path: string;
    content: string;
    reason: string;
    preview?: string;
}

// ------------------------------
// SAFE JSON EXTRACTION HELPER
// ------------------------------
function extractJSON(text: string): string {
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
export async function generateCode(
    model: string,
    userPrompt: string,
    fileContent: string,
    filePath: string,
    mode: string
): Promise<any> {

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

        const req = http.request(
            {
                hostname: 'localhost',
                port: 11434,
                path: '/api/generate',
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Content-Length': Buffer.byteLength(requestBody)
                },
                timeout: 60000 // ✅ 60 sec timeout (IMPORTANT FIX)
            },
            (res) => {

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

                            const result: OllamaResponse = JSON.parse(outputStr);

                            // Validate structure strictly
                            if (
                                !result ||
                                !result.action ||
                                !result.content ||
                                !result.path
                            ) {
                                throw new Error("Invalid JSON structure");
                            }

                            resolve(result);

                        } catch (err) {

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

                    } catch (e: any) {
                        reject(new Error(`Parse error: ${e.message}`));
                    }
                });
            }
        );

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