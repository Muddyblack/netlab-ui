import * as vscode from 'vscode';

export async function openChat(): Promise<void> {
  try {
    await vscode.commands.executeCommand('workbench.action.chat.open');
  } catch {
    void vscode.window.showWarningMessage('Enable Chat in VS Code or use another agent in the AI agents panel.');
  }
}
