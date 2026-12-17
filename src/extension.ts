import * as vscode from 'vscode';
import { getWebviewContent } from './webview';
import { generateCode, listInstalledModels, isTrivialPrompt } from './ollama';
import * as diff from 'diff';
import { initRAG, getRAGContextWithSources, getRAGStatus, reindexFile } from './rag/ragManager';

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

export function activate(context: vscode.ExtensionContext) {
    const outputChannel = vscode.window.createOutputChannel('Ark Coder');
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

    // Track original/final code for previews
    const previewStates = new Map<string, { original: string, final: string }>();

    // Register command FIRST so it is always available
    let disposable = vscode.commands.registerCommand('ollama-coder.open', () => {
        const panel = vscode.window.createWebviewPanel(
            'ollamaCoder',
            'Ark Coder',
            vscode.ViewColumn.Two,
            {
                enableScripts: true,
                retainContextWhenHidden: true
            }
        );

        panel.webview.html = getWebviewContent();

        let currentAbortController: AbortController | null = null;

        const sendModelsAndRagStatus = async () => {
            const status = getRAGStatus();
            panel.webview.postMessage({ command: 'ragStatus', ...status });
            try {
                const models = await listInstalledModels();
                panel.webview.postMessage({ command: 'modelsList', models });
            } catch (err: any) {
                panel.webview.postMessage({ command: 'modelsList', models: [], error: err.message });
            }
        };

        panel.webview.onDidReceiveMessage(async (message) => {
            if (message.command === 'initWebview' || message.command === 'refreshModels') {
                await sendModelsAndRagStatus();
                return;
            }

            if (message.command === 'stopGeneration') {
                if (currentAbortController) {
                    currentAbortController.abort();
                    currentAbortController = null;
                }
                panel.webview.postMessage({ command: 'loading', state: false });
                panel.webview.postMessage({ command: 'streamEnd' });
                return;
            }

            if (message.command === 'sendMessage') {
                const userPrompt = message.text;
                const mode = message.model;
                let model = message.modelName || '';

                if (!model) {
                    try {
                        const installed = await listInstalledModels();
                        if (installed.length === 0) {
                            panel.webview.postMessage({
                                command: 'error',
                                text: 'No Ollama chat models found. Pull a model (e.g. `ollama pull llama3.2:latest`) and click ↻.'
                            });
                            return;
                        }
                        model = installed[0].name; // Lightest installed model
                    } catch (err: any) {
                        panel.webview.postMessage({ command: 'error', text: err.message });
                        return;
                    }
                }

                let filePath = "";
                let fileContent = "";

                // Always read the active file — used by both agent and chat mode
                const activeEditor = vscode.window.activeTextEditor || lastActiveEditor;
                if (activeEditor) {
                    filePath = activeEditor.document.uri.fsPath;
                    fileContent = activeEditor.document.getText();
                }

                if (mode === "agent") {
                    if (!activeEditor) {
                        panel.webview.postMessage({
                            command: 'error',
                            text: 'Please focus a file first to use Agent Mode.'
                        });
                        return;
                    }
                    // Clear any existing preview state for this file
                    previewStates.delete(filePath);
                }

                // Cancel any previous in-flight generation
                if (currentAbortController) {
                    currentAbortController.abort();
                }
                const abortController = new AbortController();
                currentAbortController = abortController;

                // Show loading immediately before RAG retrieval
                panel.webview.postMessage({ command: 'loading', state: true });

                // ── RAG: retrieve relevant repo context ────────────────────────
                // Skip RAG for trivial chat greetings OR standalone single-file edits
                // (avoids swapping nomic-embed-text into 8 GB RAM unnecessarily)
                let ragContext = '';
                let ragSources: string[] = [];
                const skipChat = mode === 'chat' && isTrivialPrompt(userPrompt);
                const isStandaloneEdit = mode === 'agent' && !/\b(import|require|from\s+\.)\b/.test(fileContent);
                if (!skipChat && !isStandaloneEdit) {
                    const ragRes = await getRAGContextWithSources(userPrompt, filePath).catch(() => ({ context: '', sources: [] }));
                    ragContext = ragRes.context;
                    ragSources = ragRes.sources;
                }
                // ──────────────────────────────────────────────────────────────

                if (abortController.signal.aborted) {
                    panel.webview.postMessage({ command: 'loading', state: false });
                    return;
                }

                let streamStarted = false;
                try {
                    if (mode === "chat") {
                        const response = await generateCode(
                            model,
                            userPrompt,
                            fileContent,
                            filePath,
                            mode,
                            ragContext,
                            (token: string) => {
                                if (!streamStarted) {
                                    streamStarted = true;
                                    panel.webview.postMessage({ command: 'streamStart', sources: ragSources });
                                }
                                panel.webview.postMessage({ command: 'streamChunk', text: token });
                            },
                            abortController.signal
                        );
                        panel.webview.postMessage({ command: 'loading', state: false });

                        if (streamStarted) {
                            panel.webview.postMessage({ command: 'streamEnd' });
                        } else {
                            panel.webview.postMessage({
                                command: 'response',
                                text: typeof response === "string" ? response : (response?.preview || "Done"),
                                sources: ragSources
                            });
                        }
                        return;
                    }

                    const response = await generateCode(
                        model,
                        userPrompt,
                        fileContent,
                        filePath,
                        mode,
                        ragContext,
                        undefined,
                        abortController.signal
                    );
                    panel.webview.postMessage({ command: 'loading', state: false });

                    // Agent Mode Handling
                    if (response.action === "write_file" && response.content) {
                        const newCode = response.content;
                        // Normalize line endings so CRLF vs LF doesn't show the whole file as changed
                        const normalizedOriginal = fileContent.replace(/\r\n/g, '\n');
                        const normalizedNew = newCode.replace(/\r\n/g, '\n');
                        const diffResult = diff.diffLines(normalizedOriginal, normalizedNew);
                        const hasChanges = diffResult.some(part => part.added || part.removed);

                        if (hasChanges) {
                            // PREVIEW GENERATION
                            let previewText = "";
                            const deletions: vscode.Range[] = [];
                            const additions: vscode.Range[] = [];
                            let currentLine = 0;

                            diffResult.forEach((part) => {
                                const lineCount = part.count || 0;
                                if (part.removed) {
                                    deletions.push(new vscode.Range(currentLine, 0, currentLine + lineCount - 1, 0));
                                    previewText += part.value;
                                    currentLine += lineCount;
                                } else if (part.added) {
                                    additions.push(new vscode.Range(currentLine, 0, currentLine + lineCount - 1, 0));
                                    previewText += part.value;
                                    currentLine += lineCount;
                                } else {
                                    previewText += part.value;
                                    currentLine += lineCount;
                                }
                            });

                            // Store state — use normalized versions to prevent CRLF ghost changes
                            previewStates.set(filePath, { original: normalizedOriginal, final: normalizedNew });

                            const editor = vscode.window.activeTextEditor || lastActiveEditor;
                            if (editor && editor.document.uri.fsPath === filePath) {
                                // Apply Preview to File
                                const document = editor.document;
                                const fullRange = new vscode.Range(
                                    document.lineAt(0).range.start,
                                    document.lineAt(document.lineCount - 1).range.end
                                );
                                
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
                                    language: getLanguageFromPath(filePath)
                                }
                            });
                        } else {
                            panel.webview.postMessage({
                                command: 'response',
                                text: `Review complete: No changes needed. The file already implements this.\n\nSummary: ${response.preview || response.reason || 'Code already matches request.'}`
                            });
                        }
                    } else {
                        panel.webview.postMessage({
                            command: 'response',
                            text: response.preview || response.reason || "No changes suggested."
                        });
                    }

                } catch (error: any) {
                    panel.webview.postMessage({ command: 'loading', state: false });
                    if (streamStarted) {
                        panel.webview.postMessage({ command: 'streamEnd' });
                    }
                    if (error?.message === 'Generation stopped by user.') {
                        if (!streamStarted) {
                            panel.webview.postMessage({ command: 'response', text: 'Generation stopped.' });
                        }
                    } else {
                        outputChannel.appendLine(`Error: ${error.message}`);
                        panel.webview.postMessage({ command: 'error', text: error.message });
                    }
                } finally {
                    if (currentAbortController === abortController) {
                        currentAbortController = null;
                    }
                }
            }

            if (message.command === 'applyChanges') {
                const { path } = message.data;
                const state = previewStates.get(path);
                if (!state) return;

                try {
                    const uri = vscode.Uri.file(path);
                    const edit = new vscode.WorkspaceEdit();
                    const document = await vscode.workspace.openTextDocument(uri);
                    const fullRange = new vscode.Range(
                        document.lineAt(0).range.start,
                        document.lineAt(document.lineCount - 1).range.end
                    );
                    
                    edit.replace(uri, fullRange, state.final);
                    await vscode.workspace.applyEdit(edit);

                    clearDecorations();
                    previewStates.delete(path);
                    vscode.window.showInformationMessage("Changes applied!");
                } catch (err: any) {
                    vscode.window.showErrorMessage("Failed to apply: " + err.message);
                }
            }

            if (message.command === 'cancelChanges') {
                const editor = vscode.window.activeTextEditor || lastActiveEditor;
                if (!editor) return;
                
                const path = editor.document.uri.fsPath;
                const state = previewStates.get(path);
                if (state) {
                    const edit = new vscode.WorkspaceEdit();
                    const fullRange = new vscode.Range(
                        editor.document.lineAt(0).range.start,
                        editor.document.lineAt(editor.document.lineCount - 1).range.end
                    );
                    edit.replace(editor.document.uri, fullRange, state.original);
                    vscode.workspace.applyEdit(edit);
                    previewStates.delete(path);
                }
                clearDecorations();
            }
        });

        panel.onDidDispose(() => {
            clearDecorations();
        });
    });

    context.subscriptions.push(disposable);

    // ── RAG: background initialise for current workspace ────────────────
    try {
        const workspaceFolders = vscode.workspace.workspaceFolders;
        if (workspaceFolders && workspaceFolders.length > 0) {
            const workspaceRoot = workspaceFolders[0].uri.fsPath;
            initRAG(workspaceRoot).catch(err =>
                outputChannel.appendLine(`RAG init error: ${err.message}`)
            );

            // Re-index a file every time it is saved
            context.subscriptions.push(
                vscode.workspace.onDidSaveTextDocument(doc => {
                    reindexFile(doc.uri.fsPath).catch(() => { });
                })
            );
        }
    } catch (e: any) {
        outputChannel.appendLine(`Workspace RAG setup error: ${e.message}`);
    }
}

function getLanguageFromPath(filePath: string): string {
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

export function deactivate() { }