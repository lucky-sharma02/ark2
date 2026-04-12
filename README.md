# Ollama Coder VS Code Extension

An AI-powered code assistant using a local Ollama instance.

## Instructions to Run

1. Open a terminal in this directory.
2. Install dependencies by running:
   ```bash
   npm install
   ```
3. Compile the extension by running:
   ```bash
   npm run compile
   ```
4. Open this directory in VS Code:
   ```bash
   code .
   ```
5. Press `F5` to open a new VS Code window with the extension loaded.
6. In the new window, open the Command Palette (`Ctrl+Shift+P` / `Cmd+Shift+P`) and run **"Open Ollama Coder"**.
7. The side panel will open. Ensure you have a file open in your editor, type a prompt, make sure Ollama is running (`llama3` or `mistral` by default), and click **Send**.
