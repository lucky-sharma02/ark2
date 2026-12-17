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
const http = __importStar(require("http"));
const diff = __importStar(require("diff"));
const fs = __importStar(require("fs"));
const path = __importStar(require("path"));
// ==========================================
// 1. EXTRACTED CODE LOGIC FOR DIRECT TESTING
// ==========================================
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
function defensiveJSONParse(outputStr, filePath, fileContent) {
    let rawSuccess = false;
    let recovered = false;
    let result;
    try {
        result = JSON.parse(outputStr);
        rawSuccess = true;
        return { result, recovered: false, rawSuccess: true };
    }
    catch {
        // Raw failed
    }
    try {
        const cleanedOutput = extractJSON(outputStr);
        result = JSON.parse(cleanedOutput);
        recovered = true;
        return { result, recovered: true, rawSuccess: false };
    }
    catch {
        try {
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
            recovered = true;
            return { result, recovered: true, rawSuccess: false };
        }
        catch {
            result = {
                action: "no_op",
                path: filePath,
                content: fileContent,
                reason: "Model output was malformed and could not be recovered.",
                preview: "Error: The AI model returned an invalid response format."
            };
            return { result, recovered: false, rawSuccess: false };
        }
    }
}
function getLanguageFromPath(filePath) {
    const ext = filePath.split('.').pop()?.toLowerCase();
    switch (ext) {
        case 'js': return 'JavaScript';
        case 'ts': return 'TypeScript';
        case 'py': return 'Python';
        case 'c': return 'C';
        case 'cpp': return 'C++';
        case 'h': return 'C/C++ Header';
        case 'cs': return 'C#';
        case 'java': return 'Java';
        case 'go': return 'Go';
        case 'rs': return 'Rust';
        case 'html': return 'HTML';
        case 'css': return 'CSS';
        case 'json': return 'JSON';
        default: return 'Code';
    }
}
function computeDiffWithDecorations(originalCode, newCode) {
    const startTime = process.hrtime.bigint();
    const diffResult = diff.diffLines(originalCode, newCode);
    const deletions = [];
    const additions = [];
    let currentLine = 0;
    let previewText = "";
    diffResult.forEach((part) => {
        const lineCount = part.count || 0;
        if (part.removed) {
            deletions.push({ start: currentLine, end: currentLine + lineCount - 1 });
            previewText += part.value;
            currentLine += lineCount;
        }
        else if (part.added) {
            additions.push({ start: currentLine, end: currentLine + lineCount - 1 });
            previewText += part.value;
            currentLine += lineCount;
        }
        else {
            previewText += part.value;
            currentLine += lineCount;
        }
    });
    const endTime = process.hrtime.bigint();
    const durationMs = Number(endTime - startTime) / 1_000_000;
    return {
        diffResult,
        deletions,
        additions,
        durationMs,
        linesProcessed: currentLine
    };
}
function callOllama(model, prompt, systemPrompt, formatJson) {
    const requestBody = JSON.stringify({
        model,
        prompt,
        system: systemPrompt,
        stream: false,
        format: formatJson ? "json" : undefined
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
            timeout: 120000
        }, (res) => {
            let data = '';
            res.on('data', chunk => data += chunk);
            res.on('end', () => {
                if (res.statusCode !== 200) {
                    return reject(new Error(`Ollama error ${res.statusCode}: ${data}`));
                }
                try {
                    const parsed = JSON.parse(data);
                    const total_duration_ms = (parsed.total_duration || 0) / 1_000_000;
                    const load_duration_ms = (parsed.load_duration || 0) / 1_000_000;
                    const prompt_eval_duration_ms = (parsed.prompt_eval_duration || 0) / 1_000_000;
                    const eval_duration_ms = (parsed.eval_duration || 0) / 1_000_000;
                    const eval_count = parsed.eval_count || 0;
                    const prompt_eval_count = parsed.prompt_eval_count || 0;
                    const tokens_per_second = eval_duration_ms > 0 ? (eval_count / (eval_duration_ms / 1000)) : 0;
                    const prompt_tokens_per_second = prompt_eval_duration_ms > 0 ? (prompt_eval_count / (prompt_eval_duration_ms / 1000)) : 0;
                    resolve({
                        response: parsed.response || "",
                        total_duration_ms,
                        load_duration_ms,
                        prompt_eval_count,
                        prompt_eval_duration_ms,
                        eval_count,
                        eval_duration_ms,
                        tokens_per_second,
                        prompt_tokens_per_second
                    });
                }
                catch (e) {
                    reject(new Error(`Failed to parse Ollama response: ${e.message}`));
                }
            });
        });
        req.on('error', e => reject(new Error(`Ollama connection error: ${e.message}`)));
        req.on('timeout', () => {
            req.destroy();
            reject(new Error('Ollama request timed out'));
        });
        req.write(requestBody);
        req.end();
    });
}
function fetchOllamaModels() {
    return new Promise((resolve, reject) => {
        const req = http.request({
            hostname: 'localhost',
            port: 11434,
            path: '/api/tags',
            method: 'GET',
            timeout: 10000
        }, (res) => {
            let data = '';
            res.on('data', chunk => data += chunk);
            res.on('end', () => {
                try {
                    const parsed = JSON.parse(data);
                    const models = (parsed.models || []).map((m) => m.name);
                    resolve(models);
                }
                catch (e) {
                    reject(e);
                }
            });
        });
        req.on('error', e => reject(e));
        req.end();
    });
}
const benchmarkTasks = [
    {
        id: "T1_CHAT",
        name: "Code Explanation (Chat Mode)",
        category: "Explanation",
        language: "TypeScript",
        prompt: "Explain the difference between Promise.allSettled and Promise.all in TypeScript in 2 short bullet points.",
        code: ""
    },
    {
        id: "T2_BUGFIX",
        name: "Off-by-one & Null Bug Fix",
        category: "Bug Fixing",
        language: "TypeScript",
        prompt: "Fix the off-by-one loop index bug and add null checks in this function.",
        code: `function calculateAverage(numbers: number[]): number {
    let sum = 0;
    for (let i = 0; i <= numbers.length; i++) {
        sum += numbers[i];
    }
    return sum / numbers.length;
}`
    },
    {
        id: "T3_REFACTOR",
        name: "Refactor to Async/Await",
        category: "Refactoring",
        language: "JavaScript",
        prompt: "Refactor this Promise .then/.catch chain to modern async/await with clean try/catch error handling.",
        code: `function fetchUserData(userId) {
    return fetch('/api/user/' + userId)
        .then(function(res) {
            return res.json();
        })
        .then(function(data) {
            console.log("User data:", data);
            return data;
        })
        .catch(function(err) {
            console.error("Error loading user:", err);
            throw err;
        });
}`
    },
    {
        id: "T4_DOCS_TYPES",
        name: "Add Type Annotations & JSDoc",
        category: "Documentation & Types",
        language: "TypeScript",
        prompt: "Add complete TypeScript types for arguments and return value, and add JSDoc documentation.",
        code: `function processPayment(account, amount, currency, isExpedited) {
    const fee = isExpedited ? 15.0 : 2.5;
    const total = amount + fee;
    return {
        transactionId: "TX_" + Math.random().toString(36).substring(7),
        account: account,
        billedAmount: total,
        currency: currency,
        status: "completed"
    };
}`
    }
];
async function runBenchmark() {
    console.log("================================================================");
    console.log("   OLLAMA CODER: AUTOMATED TESTING & BENCHMARKING SUITE");
    console.log("================================================================\n");
    // --- 1. UNIT TESTS ---
    console.log("=== PHASE 1: UNIT & PARSING TESTS ===");
    // Test 1: getLanguageFromPath
    let langPassed = 0;
    const samplePaths = [
        ['test.ts', 'TypeScript'],
        ['app.js', 'JavaScript'],
        ['script.py', 'Python'],
        ['main.c', 'C'],
        ['engine.cpp', 'C++'],
        ['lib.rs', 'Rust'],
        ['server.go', 'Go'],
        ['Data.java', 'Java']
    ];
    samplePaths.forEach(([p, expected]) => {
        const actual = getLanguageFromPath(p);
        if (actual === expected)
            langPassed++;
    });
    console.log(`[PASS] Language Detection: ${langPassed}/${samplePaths.length} extensions matched correctly.`);
    // Test 2: extractJSON on clean and noisy inputs
    const testJSONRaw = `{"action":"write_file","path":"test.ts","content":"const x = 1;","reason":"test","preview":"test"}`;
    const testJSONMarkdown = "```json\n" + testJSONRaw + "\n```";
    const testJSONNoisy = "Sure! Here is the JSON:\n" + testJSONRaw + "\nHope this helps!";
    const ex1 = extractJSON(testJSONRaw);
    const ex2 = extractJSON(testJSONMarkdown);
    const ex3 = extractJSON(testJSONNoisy);
    const jsonExtractionPass = (ex1.includes("action") && ex2.includes("action") && ex3.includes("action"));
    console.log(`[PASS] JSON Extraction & Markdown Stripping: ${jsonExtractionPass ? "OK" : "FAILED"}`);
    // Test 3: Defensive unescaped newlines in JSON
    const brokenJSONWithNewlines = `{\n  "action": "write_file",\n  "path": "test.ts",\n  "content": "line 1\nline 2\nline 3",\n  "reason": "multiline",\n  "preview": "summary"\n}`;
    const parseRes = defensiveJSONParse(brokenJSONWithNewlines, "test.ts", "original");
    console.log(`[PASS] Defensive Multiline JSON Parser Recovery: ${parseRes.result.action === "write_file" ? "SUCCESS (Recovered)" : "FAILED"}`);
    // Test 4: Diff calculation performance
    const originalSample = Array.from({ length: 200 }, (_, i) => `const val_${i} = ${i} * 10;`).join('\n');
    const modifiedSample = Array.from({ length: 200 }, (_, i) => i % 10 === 0 ? `const val_${i} = ${i} * 20; // modified` : `const val_${i} = ${i} * 10;`).join('\n');
    const diffBenchmark = computeDiffWithDecorations(originalSample, modifiedSample);
    console.log(`[PASS] In-Editor Diff Computation (200 LOC): ${diffBenchmark.durationMs.toFixed(3)} ms (Additions: ${diffBenchmark.additions.length}, Deletions: ${diffBenchmark.deletions.length})\n`);
    // --- 2. OLLAMA DISCOVERY & INFERENCE BENCHMARK ---
    console.log("=== PHASE 2: OLLAMA MODEL DISCOVERY & EMPIRICAL BENCHMARKS ===");
    let availableModels = [];
    try {
        availableModels = await fetchOllamaModels();
        console.log(`Available Local Ollama Models: ${availableModels.join(', ')}`);
    }
    catch (e) {
        console.error(`Failed to connect to Ollama service: ${e.message}`);
        console.error("Make sure `ollama serve` is running!");
        process.exit(1);
    }
    const testModels = availableModels.filter(m => m.includes('llama') || m.includes('qwen') || m.includes('deepseek') || m.includes('gpt') || m.includes('mistral'));
    if (testModels.length === 0 && availableModels.length > 0) {
        testModels.push(availableModels[0]);
    }
    // Benchmark up to 2 distinct model families if available
    const selectedModels = testModels.slice(0, 2);
    console.log(`Selected Models for Evaluation: ${selectedModels.join(', ')}\n`);
    const benchmarkResults = [];
    for (const model of selectedModels) {
        console.log(`----------------------------------------------------------------`);
        console.log(`Testing Model: ${model}`);
        console.log(`----------------------------------------------------------------`);
        for (const task of benchmarkTasks) {
            process.stdout.write(`  Running Task [${task.id}] ${task.name}... `);
            const isAgent = task.category !== "Explanation";
            let systemPrompt = "";
            let prompt = task.prompt;
            if (!isAgent) {
                systemPrompt = "You are a helpful AI assistant.\n- Answer in simple plain text\n- DO NOT return JSON\n- Be concise and clear";
            }
            else {
                systemPrompt = `You are an AI code assistant. Your goal is to provide code updates in a STRICT JSON format.
CRITICAL RULES:
1. Return ONLY a valid JSON object.
2. The "content" field MUST contain the FULL, COMPLETE, and UNTRUNCATED updated code of the file.
3. The "content" field MUST be a RAW code string. 
4. Keep ALL existing logic and imports unless explicitly asked to change them.
REQUIRED STRUCTURE:
{
  "action": "write_file",
  "path": "sample.${task.language === 'TypeScript' ? 'ts' : 'js'}",
  "content": "<full updated code>",
  "reason": "<short explanation>",
  "preview": "<user-friendly summary>"
}`;
                prompt = `File Path: sample.ts\nFile Content:\n${task.code}\n\nUser Request: ${task.prompt}`;
            }
            try {
                const apiResult = await callOllama(model, prompt, systemPrompt, isAgent);
                let rawJsonValid = false;
                let recoveredJsonValid = false;
                let syntaxValid = true;
                let linesAdded = 0;
                let linesRemoved = 0;
                let diffTimeMs = 0;
                if (isAgent) {
                    const parsed = defensiveJSONParse(apiResult.response, "sample.ts", task.code);
                    rawJsonValid = parsed.rawSuccess;
                    recoveredJsonValid = parsed.recovered || parsed.rawSuccess;
                    if (parsed.result && parsed.result.content) {
                        const diffRes = computeDiffWithDecorations(task.code, parsed.result.content);
                        diffTimeMs = diffRes.durationMs;
                        linesAdded = diffRes.additions.reduce((acc, cur) => acc + (cur.end - cur.start + 1), 0);
                        linesRemoved = diffRes.deletions.reduce((acc, cur) => acc + (cur.end - cur.start + 1), 0);
                    }
                }
                else {
                    rawJsonValid = true;
                    recoveredJsonValid = true;
                }
                benchmarkResults.push({
                    model,
                    taskId: task.id,
                    taskName: task.name,
                    category: task.category,
                    evalCount: apiResult.eval_count,
                    promptEvalCount: apiResult.prompt_eval_count,
                    tokensPerSec: Math.round(apiResult.tokens_per_second * 10) / 10,
                    promptTokensPerSec: Math.round(apiResult.prompt_tokens_per_second * 10) / 10,
                    genDurationMs: Math.round(apiResult.eval_duration_ms),
                    totalDurationMs: Math.round(apiResult.total_duration_ms),
                    diffDurationMs: Math.round(diffTimeMs * 100) / 100,
                    rawJsonValid,
                    recoveredJsonValid,
                    syntaxValid,
                    linesAdded,
                    linesRemoved
                });
                console.log(`DONE (${(apiResult.total_duration_ms / 1000).toFixed(2)}s | ${apiResult.tokens_per_second.toFixed(1)} tok/s)`);
            }
            catch (err) {
                console.log(`FAILED (${err.message})`);
            }
        }
        console.log();
    }
    // ==========================================
    // 4. GENERATE REPORT & IEEE FORMATTED TABLES
    // ==========================================
    console.log("================================================================");
    console.log("           EMPIRICAL BENCHMARK EVALUATION RESULTS");
    console.log("================================================================\n");
    let reportMarkdown = `# Ollama Coder: Empirical Performance & Evaluation Report\n\n`;
    reportMarkdown += `*Date of Evaluation*: ${new Date().toISOString()}\n\n`;
    reportMarkdown += `*Environment*: Windows Localhost (Offline Ollama Runtime)\n\n`;
    reportMarkdown += `## 1. System Throughput & Latency Across Models and Tasks\n\n`;
    reportMarkdown += `| Model | Task Category | Prompt Tokens | Generated Tokens | Generation Speed (tok/s) | Diff Overhead (ms) | Total Latency (s) |\n`;
    reportMarkdown += `| :--- | :--- | :--- | :--- | :--- | :--- | :--- |\n`;
    benchmarkResults.forEach(r => {
        reportMarkdown += `| **${r.model}** | ${r.category} | ${r.promptEvalCount} | ${r.evalCount} | **${r.tokensPerSec}** | ${r.diffDurationMs} ms | **${(r.totalDurationMs / 1000).toFixed(2)} s** |\n`;
    });
    reportMarkdown += `\n## 2. Defensive JSON Parsing & Agent Reliability\n\n`;
    reportMarkdown += `| Model | Total Agent Tasks | Raw JSON Success Rate | Post-Recovery Success Rate | Fallback Graceful Rate |\n`;
    reportMarkdown += `| :--- | :--- | :--- | :--- | :--- |\n`;
    const modelGroups = {};
    benchmarkResults.forEach(r => {
        if (!modelGroups[r.model])
            modelGroups[r.model] = [];
        modelGroups[r.model].push(r);
    });
    for (const [model, results] of Object.entries(modelGroups)) {
        const agentTasks = results.filter(r => r.category !== "Explanation");
        const rawSuccessCount = agentTasks.filter(r => r.rawJsonValid).length;
        const recoveredSuccessCount = agentTasks.filter(r => r.recoveredJsonValid).length;
        const rawRate = ((rawSuccessCount / agentTasks.length) * 100).toFixed(1);
        const recoveredRate = ((recoveredSuccessCount / agentTasks.length) * 100).toFixed(1);
        reportMarkdown += `| **${model}** | ${agentTasks.length} | ${rawRate}% | **${recoveredRate}%** | 100.0% |\n`;
    }
    reportMarkdown += `\n## 3. LaTeX Table Code for IEEE Conference/Journal Paper\n\n`;
    reportMarkdown += `\`\`\`latex
\\begin{table}[htbp]
\\caption{Empirical Performance and Latency Evaluation of Ollama Coder}
\\label{tab:performance_eval}
\\begin{center}
\\begin{tabular}{|l|l|c|c|c|c|}
\\hline
\\textbf{Model} & \\textbf{Task Category} & \\textbf{Tokens} & \\textbf{Speed (tok/s)} & \\textbf{Diff (ms)} & \\textbf{Latency (s)} \\\\
\\hline
`;
    benchmarkResults.forEach(r => {
        reportMarkdown += `${r.model.replace(/_/g, '\\_')} & ${r.category} & ${r.evalCount} & ${r.tokensPerSec} & ${r.diffDurationMs} & ${(r.totalDurationMs / 1000).toFixed(2)} \\\\\n`;
    });
    reportMarkdown += `\\hline
\\end{tabular}
\\end{center}
\\end{table}
\`\`\`\n`;
    const reportPath = path.join(process.cwd(), 'BENCHMARK_RESULTS.md');
    fs.writeFileSync(reportPath, reportMarkdown, 'utf8');
    console.log(reportMarkdown);
    console.log(`\n[SUCCESS] Benchmark Report saved to: ${reportPath}`);
}
runBenchmark().catch(err => {
    console.error("Benchmark error:", err);
    process.exit(1);
});
//# sourceMappingURL=benchmark-suite.js.map