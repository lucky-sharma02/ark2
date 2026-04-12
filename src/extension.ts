import * as vscode from 'vscode';
import { getWebviewContent } from './webview';
import { generateCode } from './ollama';
import * as diff from 'diff';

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
    const outputChannel = vscode.window.createOutputChannel('Ollama Coder');
    let lastActiveEditor = vscode.window.activeTextEditor;

    vscode.window.onDidChangeActiveTextEditor(editor => {
        if (editor) {
            lastActiveEditor = editor;
        }
    });

    const clearDecorations = () => {
        // ✅ FIX: Use lastActiveEditor if activeTextEditor is null (sidebar focus)
        const editor = vscode.window.activeTextEditor || lastActiveEditor;
        if (editor) {
            editor.setDecorations(deletionDecorationType, []);
            editor.setDecorations(additionIndicatorDecorationType, []);
        }
    };

    let disposable = vscode.commands.registerCommand('ollama-coder.open', () => {
        const panel = vscode.window.createWebviewPanel(
            'ollamaCoder',
            'Ollama Coder',
            vscode.ViewColumn.Two,
            {
                enableScripts: true,
                retainContextWhenHidden: true
            }
        );

        panel.webview.html = getWebviewContent();

        panel.webview.onDidReceiveMessage(async (message) => {
            if (message.command === 'sendMessage') {
                const userPrompt = message.text;
                const mode = message.model;
                const model = "llama3.2:latest"; 

                let filePath = "";
                let fileContent = "";

                if (mode === "agent") {
                    // ✅ FIX: Use lastActiveEditor if activeTextEditor is null (sidebar focus)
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
                }

                panel.webview.postMessage({ command: 'loading', state: true });

                try {
                    const response = await generateCode(
                        model,
                        userPrompt,
                        fileContent,
                        filePath,
                        mode
                    );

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

                        // Check if there are ACTUAL differences (not just all 'unchanged')
                        const hasChanges = diffResult.some(part => part.added || part.removed);

                        if (hasChanges) {
                            // Calculate decorations for the editor
                            const deletions: vscode.Range[] = [];
                            const additions: vscode.Range[] = [];

                            let currentLine = 0;
                            diffResult.forEach((part) => {
                                if (part.removed) {
                                    const startLine = currentLine;
                                    const endLine = currentLine + (part.count || 0) - 1;
                                    deletions.push(new vscode.Range(startLine, 0, endLine, 0));
                                    currentLine += (part.count || 0);
                                } else if (part.added) {
                                    const highlightLine = Math.max(0, currentLine - 1);
                                    additions.push(new vscode.Range(highlightLine, 0, highlightLine, 0));
                                } else {
                                    currentLine += (part.count || 0);
                                }
                            });

                            const editor = vscode.window.activeTextEditor;
                            if (editor && editor.document.uri.fsPath === filePath) {
                                editor.setDecorations(deletionDecorationType, deletions);
                                editor.setDecorations(additionIndicatorDecorationType, additions);
                            }

                            panel.webview.postMessage({
                                command: 'confirm',
                                data: {
                                    path: filePath,
                                    newCode: newCode,
                                    diff: diffResult
                                }
                            });
                        } else {
                            // No actual changes found in the content
                            panel.webview.postMessage({
                                command: 'response',
                                text: response.preview || "I've reviewed the code and no changes are needed."
                            });
                        }
                    } else {
                        panel.webview.postMessage({
                            command: 'response',
                            text: response.preview || "No changes suggested."
                        });
                    }

                } catch (error: any) {
                    outputChannel.appendLine(`Error: ${error.message}`);
                    panel.webview.postMessage({ command: 'loading', state: false });
                    panel.webview.postMessage({ command: 'error', text: error.message });
                }
            }

            if (message.command === 'applyChanges') {
                const { path, content } = message.data;
                try {
                    const uri = vscode.Uri.file(path);
                    const edit = new vscode.WorkspaceEdit();
                    const document = await vscode.workspace.openTextDocument(uri);
                    const fullRange = new vscode.Range(
                        document.lineAt(0).range.start,
                        document.lineAt(document.lineCount - 1).range.end
                    );
                    edit.replace(uri, fullRange, content);
                    await vscode.workspace.applyEdit(edit);

                    clearDecorations();
                    vscode.window.showInformationMessage("Changes applied!");
                } catch (err: any) {
                    vscode.window.showErrorMessage("Failed to apply changes: " + err.message);
                }
            }

            if (message.command === 'cancelChanges') {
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

export function deactivate() { }