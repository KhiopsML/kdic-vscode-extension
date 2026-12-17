/**
 * The command "Create Khiops Dictionary from Data": source selection, destination confirmation,
 * progress and errors. `dictionary-builder.ts` builds the dictionaries.
 */
import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import {
  createDictionaries, dictionaryPathFor, scenarioPathProblem, type DictionaryCreationResult, type Publication,
} from './dictionary-builder';
import { findKhiopsBinary } from './khiops-runner';
import { showErrorWithOutput, type KhiopsServices } from './khiops-services';

/** Distinguish a free path from a path we cannot inspect. */
function isMissing(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT';
}

/** Keep Explorer order; the palette uses the active file or a single-file picker. */
async function selectedSourceUris(uri?: vscode.Uri, selectedUris: vscode.Uri[] = []): Promise<vscode.Uri[]> {
  const selected = [...selectedUris];
  if (uri && !selected.some(source => source.toString() === uri.toString())) { selected.unshift(uri); }
  if (!selected.length) {
    const active = vscode.window.activeTextEditor;
    if (active) { return [active.document.uri]; }
    return await vscode.window.showOpenDialog({ canSelectFiles: true, canSelectFolders: false, canSelectMany: false }) ?? [];
  }
  return [...new Map(selected.map(source => [source.toString(), source])).values()];
}

/** Whether `source` is a local data file that can be used; if not, tells the user why. */
async function isUsableSource(source: vscode.Uri): Promise<boolean> {
  if (source.scheme !== 'file' || path.extname(source.fsPath).toLowerCase() === '.kdic') {
    await vscode.window.showErrorMessage('Select a local data file other than a .kdic file.');
    return false;
  }
  try {
    if (!(await fs.promises.stat(source.fsPath)).isFile()) {
      await vscode.window.showErrorMessage('Select a local data file, not a folder.');
      return false;
    }
  } catch (error) {
    // A file that does not exist is left to Khiops, which reports it.
    if (!isMissing(error)) {
      await vscode.window.showErrorMessage(`Cannot access ${source.fsPath}: ${String(error)}`);
      return false;
    }
  }
  return true;
}

/** The Khiops executable, or undefined, after telling the user how to set one, when there is none. */
async function findBinary(source: vscode.Uri, { trace }: KhiopsServices): Promise<string | undefined> {
  const binary = findKhiopsBinary(vscode.workspace.getConfiguration('kdic', source).get<string>('khiopsPath', ''), trace);
  if (!binary) {
    const choice = await vscode.window.showErrorMessage(
      'Khiops was not found. Install Khiops or set "kdic.khiopsPath" to its executable.', 'Open Settings');
    if (choice === 'Open Settings') {
      await vscode.commands.executeCommand('workbench.action.openSettings', 'kdic.khiopsPath');
    }
  }
  return binary;
}

/** Whether something, even a broken link, is at `target`. Any error other than "not found" is thrown. */
async function pathExists(target: string): Promise<boolean> {
  try {
    await fs.promises.lstat(target);
    return true;
  } catch (error) {
    if (isMissing(error)) { return false; }
    throw error;
  }
}

/** A free name grants no permission to replace a file that might appear later. */
async function confirmDestination(destination: string): Promise<Publication | undefined> {
  if (!await pathExists(destination)) { return 'exclusive'; }
  const choice = await vscode.window.showWarningMessage(
    `Replace the existing dictionary ${destination}?`, { modal: true }, 'Replace');
  return choice === 'Replace' ? 'replace' : undefined;
}

/** Show a single summary, keeping each source's full output and any assembly failure available. */
async function reportFailures(result: DictionaryCreationResult, services: KhiopsServices): Promise<void> {
  const details: string[] = [];
  for (const { source, reason, output } of result.failures) {
    services.output.appendLine(`[Khiops] Dictionary creation failed for ${source}: ${reason}`);
    if (output) { services.output.appendLine(output); }
    details.push(`${path.basename(source)}: ${reason}`);
  }
  if (!result.ok) {
    services.output.appendLine(`[Khiops] Dictionary creation failed: ${result.reason}`);
    if (result.output) { services.output.appendLine(result.output); }
    details.unshift(result.reason);
  }
  const message = result.ok ? 'Some sources were skipped' : 'Khiops could not create the dictionary';
  await showErrorWithOutput(services, `${message}: ${details.join('; ')}`);
}

/** Confirm once before probing Khiops and only open a published result. */
async function createFromSelection(sources: vscode.Uri[], services: KhiopsServices): Promise<void> {
  if (!sources.length) { return; }
  for (const source of sources) {
    if (!await isUsableSource(source)) { return; }
  }

  const sourcePaths = sources.map(source => source.fsPath);
  const batch = sources.length > 1;
  const destination = batch ? path.join(path.dirname(sourcePaths[0]), 'dictionary.kdic') : dictionaryPathFor(sourcePaths[0]);
  const pathProblem = scenarioPathProblem(...sourcePaths, destination);
  if (pathProblem) {
    await vscode.window.showErrorMessage(pathProblem);
    return;
  }

  const binary = await findBinary(sources[0], services);
  if (!binary) { return; }

  const publication = await confirmDestination(destination);
  if (!publication) { return; }

  const result = await vscode.window.withProgress({
    location: vscode.ProgressLocation.Notification,
    title: `Creating dictionary from ${batch ? `${sources.length} files` : path.basename(sourcePaths[0])}`,
    cancellable: false,
  }, async progress => {
    await services.checkVersion(binary);
    return createDictionaries({
      binary,
      sources: sourcePaths,
      destination,
      publication,
      trace: services.trace,
      onSourceStarted: batch ? source => progress.report({ message: `Creating dictionary from ${path.basename(source)}` }) : undefined,
    });
  });

  if (!result.ok || result.failures.length) { await reportFailures(result, services); }
  if (!result.ok) { return; }

  const document = await vscode.workspace.openTextDocument(vscode.Uri.file(destination));
  await vscode.window.showTextDocument(document);
}

/** Registers the user-initiated dictionary creation command. */
export function registerDictionaryCreation(context: vscode.ExtensionContext, services: KhiopsServices): void {
  context.subscriptions.push(vscode.commands.registerCommand(
    'kdic.createDictionaryFromFile', async (uri?: vscode.Uri, selectedUris?: vscode.Uri[]) => {
    try {
      await createFromSelection(await selectedSourceUris(uri, selectedUris), services);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      services.output.appendLine(`[Khiops] Dictionary creation failed: ${message}`);
      await showErrorWithOutput(services, `Dictionary creation failed: ${message}`);
    }
  }));
}
