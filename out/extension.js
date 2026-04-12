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
exports.activate = activate;
exports.deactivate = deactivate;
const vscode = __importStar(require("vscode"));
const webview_1 = require("./webview");
const ollama_1 = require("./ollama");
const diff = __importStar(require("diff"));
// Decoration types for editor preview
const deletionDecorationType = vscode.window.createTextEditorDecorationType({
    backgroundColor: 'rgba(255, 0, 0, 0.2)',
    isWholeLine: true,
});
const additionIndicatorDecorationType = vscode.window.createTextEditorDecorationType({
    backgroundColor: 'rgba(0, 255, 0, 0.2)', // ✅ GREEN BACKGROUND for additions
    border: '1px solid rgba(0, 255, 0, 0.5)',
    isWholeLine: true,
});
function activate(context) {
    const outputChannel = vscode.window.createOutputChannel('Ollama Coder');
    let lastActiveEditor = vscode.window.activeTextEditor;
    vscode.window.onDidChangeActiveTextEditor(editor => {
        if (editor) {
            lastActiveEditor = editor;
        }
    });
    const clearDecorations = () => {
        const editor = vscode.window.activeTextEditor || lastActiveEditor;
        if (editor) {
            editor.setDecorations(deletionDecorationType, []);
            editor.setDecorations(additionIndicatorDecorationType, []);
        }
    };
    // ✅ Track original/final code for previews
    const previewStates = new Map();
    let disposable = vscode.commands.registerCommand('ollama-coder.open', () => {
        const panel = vscode.window.createWebviewPanel('ollamaCoder', 'Ollama Coder', vscode.ViewColumn.Two, {
            enableScripts: true,
            retainContextWhenHidden: true
        });
        panel.webview.html = (0, webview_1.getWebviewContent)();
        panel.webview.onDidReceiveMessage(async (message) => {
            if (message.command === 'sendMessage') {
                const userPrompt = message.text;
                const mode = message.model;
                const model = "llama3.2:latest";
                let filePath = "";
                let fileContent = "";
                if (mode === "agent") {
                    const editor = vscode.window.activeTextEditor || lastActiveEditor;
                    if (!editor) {
                        panel.webview.postMessage({
                            command: 'error',
                            text: 'Please focus a file first to use Agent Mode.'
                        });
                        return;
                    }
                    filePath = editor.document.uri.fsPath;
                    fileContent = editor.document.getText();
                    // Clear any existing preview state for this file
                    previewStates.delete(filePath);
                }
                panel.webview.postMessage({ command: 'loading', state: true });
                try {
                    const response = await (0, ollama_1.generateCode)(model, userPrompt, fileContent, filePath, mode);
                    panel.webview.postMessage({ command: 'loading', state: false });
                    if (mode === "chat") {
                        panel.webview.postMessage({
                            command: 'response',
                            text: typeof response === "string" ? response : (response?.preview || "Done")
                        });
                        return;
                    }
                    // Agent Mode Handling
                    if (response.action === "write_file" && response.content) {
                        const newCode = response.content;
                        const diffResult = diff.diffLines(fileContent, newCode);
                        const hasChanges = diffResult.some(part => part.added || part.removed);
                        if (hasChanges) {
                            // ✅ PREVIEW GENERATION
                            let previewText = "";
                            const deletions = [];
                            const additions = [];
                            let currentLine = 0;
                            diffResult.forEach((part) => {
                                const lineCount = part.count || 0;
                                if (part.removed) {
                                    deletions.push(new vscode.Range(currentLine, 0, currentLine + lineCount - 1, 0));
                                    previewText += part.value;
                                    currentLine += lineCount;
                                }
                                else if (part.added) {
                                    additions.push(new vscode.Range(currentLine, 0, currentLine + lineCount - 1, 0));
                                    previewText += part.value;
                                    currentLine += lineCount;
                                }
                                else {
                                    previewText += part.value;
                                    currentLine += lineCount;
                                }
                            });
                            // Store state
                            previewStates.set(filePath, { original: fileContent, final: newCode });
                            const editor = vscode.window.activeTextEditor || lastActiveEditor;
                            if (editor && editor.document.uri.fsPath === filePath) {
                                // Apply Preview to File
                                const document = editor.document;
                                const fullRange = new vscode.Range(document.lineAt(0).range.start, document.lineAt(document.lineCount - 1).range.end);
                                const edit = new vscode.WorkspaceEdit();
                                edit.replace(document.uri, fullRange, previewText);
                                await vscode.workspace.applyEdit(edit);
                                // Apply Decorations to Preview
                                editor.setDecorations(deletionDecorationType, deletions);
                                editor.setDecorations(additionIndicatorDecorationType, additions);
                                vscode.window.showWarningMessage("File is in PREVIEW mode. Apply or Cancel in the sidebar.");
                            }
                            panel.webview.postMessage({
                                command: 'confirm',
                                data: {
                                    path: filePath,
                                    newCode: newCode,
                                    diff: diffResult,
                                    language: getLanguageFromPath(filePath) // ✅ Detect language
                                }
                            });
                        }
                        else {
                            panel.webview.postMessage({
                                command: 'response',
                                text: response.preview || "I've reviewed the code and no changes are needed."
                            });
                        }
                    }
                    else {
                        panel.webview.postMessage({
                            command: 'response',
                            text: response.preview || "No changes suggested."
                        });
                    }
                }
                catch (error) {
                    outputChannel.appendLine(`Error: ${error.message}`);
                    panel.webview.postMessage({ command: 'loading', state: false }); // ✅ FIX: Re-enable button on error
                    panel.webview.postMessage({ command: 'error', text: error.message });
                }
            }
            if (message.command === 'applyChanges') {
                const { path } = message.data;
                const state = previewStates.get(path);
                if (!state)
                    return;
                try {
                    const uri = vscode.Uri.file(path);
                    const edit = new vscode.WorkspaceEdit();
                    const document = await vscode.workspace.openTextDocument(uri);
                    const fullRange = new vscode.Range(document.lineAt(0).range.start, document.lineAt(document.lineCount - 1).range.end);
                    edit.replace(uri, fullRange, state.final);
                    await vscode.workspace.applyEdit(edit);
                    clearDecorations();
                    previewStates.delete(path);
                    vscode.window.showInformationMessage("Changes applied!");
                }
                catch (err) {
                    vscode.window.showErrorMessage("Failed to apply: " + err.message);
                }
            }
            if (message.command === 'cancelChanges') {
                const editor = vscode.window.activeTextEditor || lastActiveEditor;
                if (!editor)
                    return;
                const path = editor.document.uri.fsPath;
                const state = previewStates.get(path);
                if (state) {
                    const edit = new vscode.WorkspaceEdit();
                    const fullRange = new vscode.Range(editor.document.lineAt(0).range.start, editor.document.lineAt(editor.document.lineCount - 1).range.end);
                    edit.replace(editor.document.uri, fullRange, state.original);
                    vscode.workspace.applyEdit(edit);
                    previewStates.delete(path);
                }
                clearDecorations();
            }
        });
        // Clear decorations when panel is closed
        panel.onDidDispose(() => {
            clearDecorations();
        });
    });
    context.subscriptions.push(disposable);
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
function deactivate() { }
//# sourceMappingURL=extension.js.map