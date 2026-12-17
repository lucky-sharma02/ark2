"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.getWebviewContent = getWebviewContent;
function getWebviewContent() {
    return String.raw `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Ark Coder</title>
<style>
    :root {
        --chat-bg: var(--vscode-sideBar-background);
        --user-msg-bg: var(--vscode-button-background);
        --user-msg-fg: var(--vscode-button-foreground);
        --assistant-msg-bg: var(--vscode-editorHoverWidget-background);
        --assistant-msg-border: var(--vscode-editorHoverWidget-border);
        --diff-add-bg: rgba(40, 167, 69, 0.2);
        --diff-remove-bg: rgba(220, 53, 69, 0.2);
        --diff-add-text: #28a745;
        --diff-remove-text: #dc3545;
    }

    body {
        font-family: var(--vscode-font-family);
        color: var(--vscode-editor-foreground);
        background-color: var(--chat-bg);
        display: flex;
        flex-direction: column;
        height: 100vh;
        margin: 0;
        padding: 0;
        overflow: hidden;
    }

    #chat-container {
        flex-grow: 1;
        overflow-y: auto;
        padding: 15px;
        display: flex;
        flex-direction: column;
        gap: 16px;
        scroll-behavior: smooth;
    }

    .message {
        padding: 12px 16px;
        border-radius: 8px;
        max-width: 85%;
        line-height: 1.5;
        font-size: 13px;
        position: relative;
    }

    .message-role {
        font-size: 10px;
        font-weight: bold;
        text-transform: uppercase;
        margin-bottom: 4px;
        opacity: 0.6;
    }

    .user {
        background: var(--user-msg-bg);
        color: var(--user-msg-fg);
        align-self: flex-end;
        border-bottom-right-radius: 2px;
    }

    .assistant {
        background: var(--assistant-msg-bg);
        border: 1px solid var(--assistant-msg-border);
        align-self: flex-start;
        border-bottom-left-radius: 2px;
    }

    .change-card {
        background: var(--vscode-editor-background);
        border: 1px solid var(--assistant-msg-border);
        border-radius: 8px;
        margin-top: 10px;
        overflow: hidden;
        display: flex;
        flex-direction: column;
    }

    .change-card-header {
        padding: 8px 12px;
        background: var(--vscode-editorHoverWidget-background);
        border-bottom: 1px solid var(--assistant-msg-border);
        font-weight: bold;
        font-size: 11px;
        display: flex;
        justify-content: space-between;
        align-items: center;
    }

    .diff-viewer {
        font-family: var(--vscode-editor-font-family, 'Courier New', Courier, monospace);
        font-size: 12px;
        overflow-x: auto;
        max-height: 400px;
        white-space: pre;
        padding: 0;
    }

    .diff-line {
        display: flex;
        padding: 0 8px;
        min-height: 18px;
    }

    .diff-line.added { background-color: var(--diff-add-bg); }
    .diff-line.removed { background-color: var(--diff-remove-bg); }
    
    .line-number {
        width: 30px;
        text-align: right;
        padding-right: 10px;
        opacity: 0.5;
        user-select: none;
    }

    .line-content {
        flex-grow: 1;
    }

    .diff-prefix {
        width: 15px;
        display: inline-block;
        font-weight: bold;
    }

    .diff-line.added .diff-prefix { color: var(--diff-add-text); }
    .diff-line.removed .diff-prefix { color: var(--diff-remove-text); }

    .code-block {
        background: var(--vscode-editor-background);
        padding: 12px;
        font-family: var(--vscode-editor-font-family, 'Courier New', Courier, monospace);
        font-size: 12px;
        overflow-x: auto;
        white-space: pre;
        border-bottom: 1px solid var(--assistant-msg-border);
    }

    .status-badge {
        font-size: 11px;
        font-weight: bold;
        padding: 4px 8px;
        border-radius: 4px;
        margin-top: 8px;
        display: none;
    }

    .status-badge.applied { background: var(--diff-add-bg); color: var(--diff-add-text); display: inline-block; }
    .status-badge.cancelled { background: var(--diff-remove-bg); color: var(--diff-remove-text); display: inline-block; }

    .action-buttons {
        padding: 10px;
        display: flex;
        gap: 8px;
        background: var(--vscode-editor-background);
    }

    button {
        background: var(--vscode-button-background);
        color: var(--vscode-button-foreground);
        border: none;
        padding: 6px 12px;
        border-radius: 4px;
        cursor: pointer;
        font-size: 12px;
        font-weight: 500;
    }

    button:hover { background: var(--vscode-button-hoverBackground); }
    button.secondary {
        background: var(--vscode-button-secondaryBackground);
        color: var(--vscode-button-secondaryForeground);
    }
    button.secondary:hover { background: var(--vscode-button-secondaryHoverBackground); }

    #input-container {
        padding: 15px;
        border-top: 1px solid var(--assistant-msg-border);
        background: var(--chat-bg);
    }

    textarea {
        width: 100%;
        box-sizing: border-box;
        background: var(--vscode-input-background);
        color: var(--vscode-input-foreground);
        border: 1px solid var(--vscode-input-border);
        border-radius: 4px;
        padding: 8px;
        resize: vertical;
        min-height: 60px;
        font-family: inherit;
        font-size: 13px;
        outline: none;
    }

    textarea:focus { border-color: var(--vscode-focusBorder); }

    .controls {
        display: flex;
        justify-content: space-between;
        align-items: center;
        margin-top: 8px;
    }

    select {
        background: var(--vscode-dropdown-background);
        color: var(--vscode-dropdown-foreground);
        border: 1px solid var(--vscode-dropdown-border);
        border-radius: 4px;
        padding: 4px;
        font-size: 11px;
    }

    #loading {
        display: none;
        padding: 0 15px 10px;
        font-size: 11px;
        font-style: italic;
        opacity: 0.7;
    }

    .loading-spinner {
        display: inline-block;
        width: 12px;
        height: 12px;
        border: 2px solid rgba(255,255,255,.3);
        border-radius: 50%;
        border-top-color: #fff;
        animation: spin 1s ease-in-out infinite;
        margin-right: 8px;
    }

    @keyframes spin {
        to { transform: rotate(360deg); }
    }

    #top-bar {
        display: flex;
        justify-content: space-between;
        align-items: center;
        gap: 8px;
        padding: 8px 15px;
        border-bottom: 1px solid var(--assistant-msg-border);
        background: var(--chat-bg);
        font-size: 11px;
    }

    .model-picker-wrap {
        display: flex;
        align-items: center;
        gap: 4px;
        min-width: 0;
        flex: 1;
        flex-wrap: wrap;
    }

    #model-name-select {
        max-width: 210px;
        text-overflow: ellipsis;
    }

    #custom-model-input {
        display: none;
        background: var(--vscode-input-background);
        color: var(--vscode-input-foreground);
        border: 1px solid var(--vscode-input-border);
        border-radius: 4px;
        padding: 3px 6px;
        font-size: 11px;
        width: 145px;
        outline: none;
    }

    #custom-model-input:focus {
        border-color: var(--vscode-focusBorder);
    }

    #refresh-models-btn {
        padding: 3px 7px;
        font-size: 11px;
    }

    #rag-status {
        font-size: 10px;
        padding: 2px 6px;
        border-radius: 4px;
        background: var(--assistant-msg-bg);
        border: 1px solid var(--assistant-msg-border);
        opacity: 0.85;
        white-space: nowrap;
    }

    .message-body {
        white-space: pre-wrap;
        word-break: break-word;
    }

    .chat-code-block {
        background: var(--vscode-editor-background);
        border: 1px solid var(--assistant-msg-border);
        border-radius: 6px;
        padding: 10px 12px;
        margin: 8px 0;
        font-family: var(--vscode-editor-font-family, 'Courier New', Courier, monospace);
        font-size: 12px;
        overflow-x: auto;
        white-space: pre;
    }

    .inline-code {
        background: var(--vscode-editor-background);
        padding: 1px 5px;
        border-radius: 3px;
        font-family: var(--vscode-editor-font-family, 'Courier New', Courier, monospace);
        font-size: 12px;
    }

    .send-actions {
        display: flex;
        gap: 6px;
        align-items: center;
    }

    #stop-button {
        display: none;
        background: #dc3545;
        color: #fff;
    }

    #stop-button:hover {
        background: #b02a37;
    }
</style>
</head>
<body>
    <div id="top-bar">
        <div class="model-picker-wrap">
            <select id="model-name-select" title="Select installed Ollama model">
                <option value="">Loading models...</option>
            </select>
            <input id="custom-model-input" type="text" placeholder="e.g. qwen2.5-coder:7b" />
            <button id="refresh-models-btn" class="secondary" title="Refresh installed Ollama models">↻</button>
        </div>
        <span id="rag-status">RAG: checking...</span>
    </div>
    <div id="chat-container"></div>
    <div id="loading"><span class="loading-spinner"></span>AI is thinking...</div>
    <div id="input-container">
        <textarea id="prompt-input" placeholder="Ask a question or describe changes..."></textarea>
        <div class="controls">
            <select id="mode-select">
                <option value="chat">Chat Mode</option>
                <option value="agent">Agent Mode (Refactor)</option>
            </select>
            <div class="send-actions">
                <button id="stop-button" title="Stop current response generation">Stop</button>
                <button id="send-button">Send</button>
            </div>
        </div>
    </div>

    <script>
        const vscode = acquireVsCodeApi();
        const chatContainer = document.getElementById('chat-container');
        const promptInput = document.getElementById('prompt-input');
        const sendButton = document.getElementById('send-button');
        const stopButton = document.getElementById('stop-button');
        const modeSelect = document.getElementById('mode-select');
        const modelNameSelect = document.getElementById('model-name-select');
        const customModelInput = document.getElementById('custom-model-input');
        const refreshModelsBtn = document.getElementById('refresh-models-btn');
        const ragStatusEl = document.getElementById('rag-status');
        const loadingIndicator = document.getElementById('loading');
        let activeStreamBody = null;
        let activeStreamRaw = '';

        // Request initial model list + RAG status on load
        vscode.postMessage({ command: 'initWebview' });

        modelNameSelect.onchange = () => {
            customModelInput.style.display = modelNameSelect.value === '__other__' ? 'inline-block' : 'none';
            if (modelNameSelect.value === '__other__') {
                customModelInput.focus();
            }
        };

        refreshModelsBtn.onclick = () => {
            modelNameSelect.innerHTML = '<option value="">Refreshing...</option>';
            customModelInput.style.display = 'none';
            vscode.postMessage({ command: 'refreshModels' });
        };

        stopButton.onclick = () => {
            stopButton.disabled = true;
            if (activeStreamBody) {
                activeStreamRaw += '\n\n[Stopped]';
                renderFormattedMessage(activeStreamBody, activeStreamRaw);
            }
            vscode.postMessage({ command: 'stopGeneration' });
        };

        function escapeHtml(str) {
            return str
                .replace(/&/g, '&amp;')
                .replace(/</g, '&lt;')
                .replace(/>/g, '&gt;');
        }

        function formatInlineText(str) {
            const escaped = escapeHtml(str);
            const inlineCodeRegex = new RegExp('\\x60([^\\x60\\n]+)\\x60', 'g');
            return escaped.replace(inlineCodeRegex, '<code class="inline-code">$1</code>');
        }

        function renderFormattedMessage(container, rawText) {
            const text = String(rawText || '');
            // Match fenced code blocks (including an unclosed trailing fence while streaming)
            const fenceRegex = new RegExp('\\x60\\x60\\x60(?:[a-zA-Z0-9_+-]*)[ \\t]*\\r?\\n([\\s\\S]*?)(?:\\x60\\x60\\x60|$)', 'g');
            let html = '';
            let lastIndex = 0;
            let match;

            while ((match = fenceRegex.exec(text)) !== null) {
                if (match.index > lastIndex) {
                    html += formatInlineText(text.slice(lastIndex, match.index));
                }
                const code = match[1].replace(/\s+$/, '');
                html += '<pre class="chat-code-block"><code>' + escapeHtml(code) + '</code></pre>';
                lastIndex = fenceRegex.lastIndex;
            }

            if (lastIndex < text.length) {
                html += formatInlineText(text.slice(lastIndex));
            }

            container.innerHTML = html;
        }

        function scrollToBottom() {
            chatContainer.scrollTop = chatContainer.scrollHeight;
        }

        function addMessage(role, text, type) {
            const msgDiv = document.createElement('div');
            msgDiv.className = 'message ' + type;
            
            const roleDiv = document.createElement('div');
            roleDiv.className = 'message-role';
            roleDiv.innerText = role;
            
            const textDiv = document.createElement('div');
            textDiv.className = 'message-body';
            if (type === 'assistant') {
                renderFormattedMessage(textDiv, text);
            } else {
                textDiv.innerText = text;
            }
            
            msgDiv.appendChild(roleDiv);
            msgDiv.appendChild(textDiv);

            chatContainer.appendChild(msgDiv);
            scrollToBottom();
            return msgDiv;
        }

        function renderDiff(diff) {
            const container = document.createElement('div');
            container.className = 'diff-viewer';
            
            if (!diff || !Array.isArray(diff)) {
                container.innerText = 'No diff available.';
                return container;
            }

            diff.forEach(part => {
                const lines = part.value.split('\n');
                if (lines[lines.length - 1] === '') lines.pop(); // Remove trailing empty line
                
                lines.forEach(line => {
                    const lineDiv = document.createElement('div');
                    lineDiv.className = 'diff-line' + (part.added ? ' added' : part.removed ? ' removed' : '');
                    
                    const prefix = document.createElement('span');
                    prefix.className = 'diff-prefix';
                    prefix.innerText = part.added ? '+' : part.removed ? '-' : ' ';
                    
                    const content = document.createElement('span');
                    content.className = 'line-content';
                    content.innerText = line;
                    
                    lineDiv.appendChild(prefix);
                    lineDiv.appendChild(content);
                    container.appendChild(lineDiv);
                });
            });
            
            return container;
        }

        sendButton.onclick = () => {
            const text = promptInput.value.trim();
            if (!text) return;

            const selectedModel = modelNameSelect.value === '__other__'
                ? customModelInput.value.trim()
                : modelNameSelect.value;

            addMessage('You', text, 'user');
            vscode.postMessage({
                command: 'sendMessage',
                text: text,
                model: modeSelect.value,
                modelName: selectedModel
            });
            promptInput.value = '';
        };

        promptInput.onkeydown = (e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                sendButton.click();
            }
        };

        window.addEventListener('message', event => {
            const message = event.data;
            switch (message.command) {
                case 'modelsList': {
                    const models = message.models || [];
                    modelNameSelect.innerHTML = '';
                    if (models.length === 0) {
                        const opt = document.createElement('option');
                        opt.value = '';
                        opt.innerText = message.error ? 'Ollama offline' : 'No models found';
                        modelNameSelect.appendChild(opt);
                    } else {
                        models.forEach((m, idx) => {
                            const opt = document.createElement('option');
                            opt.value = m.name;
                            const gb = m.sizeBytes ? (m.sizeBytes / (1024 * 1024 * 1024)).toFixed(1) + ' GB' : '';
                            opt.innerText = gb ? (m.name + ' (' + gb + ')') : m.name;
                            if (idx === 0) opt.selected = true; // Lightest model first for 8 GB RAM
                            modelNameSelect.appendChild(opt);
                        });
                    }
                    const otherOpt = document.createElement('option');
                    otherOpt.value = '__other__';
                    otherOpt.innerText = 'Other (Custom model)...';
                    modelNameSelect.appendChild(otherOpt);
                    customModelInput.style.display = 'none';
                    break;
                }
                case 'ragStatus': {
                    if (message.ready) {
                        ragStatusEl.innerText = 'RAG: ' + message.chunkCount + ' chunks';
                    } else {
                        ragStatusEl.innerText = 'RAG: inactive';
                    }
                    break;
                }
                case 'streamStart': {
                    activeStreamRaw = '';
                    const streamMsg = addMessage('Assistant', '', 'assistant');
                    activeStreamBody = streamMsg.querySelector('.message-body');
                    break;
                }
                case 'streamChunk': {
                    if (activeStreamBody) {
                        activeStreamRaw += message.text;
                        renderFormattedMessage(activeStreamBody, activeStreamRaw);
                        scrollToBottom();
                    }
                    break;
                }
                case 'streamEnd': {
                    if (activeStreamBody) {
                        renderFormattedMessage(activeStreamBody, activeStreamRaw);
                    }
                    activeStreamBody = null;
                    activeStreamRaw = '';
                    break;
                }
                case 'response':
                    // Defensive: If model returned raw JSON in response command, strip it
                    let displayText = message.text;
                    if (typeof displayText === 'string' && displayText.startsWith('{') && displayText.endsWith('}')) {
                        try {
                            const p = JSON.parse(displayText);
                            displayText = p.response || p.preview || p.text || displayText;
                        } catch (e) {}
                    }
                    addMessage('Assistant', displayText, 'assistant');
                    break;
                case 'error':
                    addMessage('Error', message.text, 'assistant');
                    break;
                case 'loading':
                    loadingIndicator.style.display = message.state ? 'block' : 'none';
                    sendButton.disabled = message.state;
                    sendButton.style.display = message.state ? 'none' : 'inline-block';
                    stopButton.style.display = message.state ? 'inline-block' : 'none';
                    stopButton.disabled = false;
                    break;
                case 'confirm':
                    console.info("Confirm message received:", message.data);
                    
                    const msgDiv = document.createElement('div');
                    msgDiv.className = 'message assistant';
                    
                    const roleDiv = document.createElement('div');
                    roleDiv.className = 'message-role';
                    roleDiv.innerText = 'Assistant';
                    
                    const card = document.createElement('div');
                    card.className = 'change-card';
                    
                    const header = document.createElement('div');
                    header.className = 'change-card-header';
                    header.innerHTML = '<span>Suggested ' + (message.data.language || 'Code') + ' Changes</span>';
                    
                    // ✅ Defensive: Strip accidental leading/trailing { } 
                    let cleanCode = message.data.newCode.trim();
                    if (cleanCode.startsWith('{') && cleanCode.endsWith('}') && !cleanCode.includes('\n')) {
                        // Likely a single object, maybe don't strip
                    } else if (cleanCode.startsWith('{') && cleanCode.endsWith('}')) {
                         // Likely accidental wrapping of multi-line code
                         // But be careful not to strip legitimate C/C++ blocks
                         // Only strip if it looks like the model is wrapping the whole thing
                         if (cleanCode.split('\n').length > 2) {
                            // If it's a multi-line block and looks like it was wrapped by the model
                            // we can try to be smart, but let's stick to the prompt fix mostly.
                         }
                    }

                    const codeBlock = document.createElement('div');
                    codeBlock.className = 'code-block';
                    codeBlock.innerText = cleanCode;
                    
                    const statusBadge = document.createElement('div');
                    statusBadge.className = 'status-badge';
                    
                    const footer = document.createElement('div');
                    footer.className = 'action-buttons';
                    
                    const applyBtn = document.createElement('button');
                    applyBtn.innerText = 'Apply Changes';
                    applyBtn.onclick = () => {
                        console.info("Applying changes for:", message.data.path);
                        vscode.postMessage({
                            command: 'applyChanges',
                            data: {
                                path: message.data.path,
                                content: message.data.newCode
                            }
                        });
                        
                        // ✅ PERSISTENCE: Hide buttons, show status
                        footer.style.display = 'none';
                        statusBadge.innerText = 'Changes Applied ✅';
                        statusBadge.className = 'status-badge applied';
                    };
                    
                    const cancelBtn = document.createElement('button');
                    cancelBtn.className = 'secondary';
                    cancelBtn.innerText = 'Cancel';
                    cancelBtn.onclick = () => {
                        vscode.postMessage({ command: 'cancelChanges' });
                        
                        // ✅ PERSISTENCE: Hide buttons, show status
                        footer.style.display = 'none';
                        statusBadge.innerText = 'Changes Cancelled ❌';
                        statusBadge.className = 'status-badge cancelled';
                    };
                    
                    footer.appendChild(applyBtn);
                    footer.appendChild(cancelBtn);

                    card.appendChild(header);
                    card.appendChild(codeBlock); // Use codeBlock instead of diffView
                    card.appendChild(footer);
                    
                    msgDiv.appendChild(roleDiv);
                    msgDiv.appendChild(card);
                    msgDiv.appendChild(statusBadge);
                    chatContainer.appendChild(msgDiv);
                    
                    scrollToBottom();
                    break;
            }
        });
    </script>
</body>
</html>`;
}
//# sourceMappingURL=webview.js.map