/**
 * The command "Create Khiops Dictionary from Data": source selection, header choices, destination
 * confirmation, progress and errors. `dictionary-builder.ts` builds the dictionaries.
 */
import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import {
  createDictionary, createDictionaries, dictionaryPathFor, fieldSeparatorProblem, scenarioPathProblem,
  type DictionaryBatchCreationResult, type DictionaryBatchOptions, type DictionaryCreationResult,
} from './dictionary-builder';
import { findKhiopsBinary } from './khiops-runner';
import { showErrorWithOutput, type KhiopsServices } from './khiops-services';

interface HeaderChoice extends vscode.QuickPickItem {
  headerLineUsed: boolean;
}

const HEADER_CHOICES: HeaderChoice[] = [
  { label: 'With header', description: 'The first line contains column names.', headerLineUsed: true },
  { label: 'Without header', description: 'The first line contains data.', headerLineUsed: false },
];

function isMissing(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT';
}

/** The data file: the one the menu gives, else the active editor's, else the one the user picks. */
async function sourceUri(uri?: vscode.Uri): Promise<vscode.Uri | undefined> {
  if (uri) { return uri; }
  if (vscode.window.activeTextEditor) { return vscode.window.activeTextEditor.document.uri; }
  return (await vscode.window.showOpenDialog({ canSelectFiles: true, canSelectFolders: false, canSelectMany: false }))?.[0];
}

/** Keeps Explorer selection order and removes the primary URI if VS Code also supplied it separately. */
function selectedSourceUris(uri?: vscode.Uri, selectedUris?: vscode.Uri[]): vscode.Uri[] {
  const selected = selectedUris?.length ? [...selectedUris] : uri ? [uri] : [];
  if (uri && !selected.some(source => source.toString() === uri.toString())) { selected.unshift(uri); }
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

/** Whether the destination can be written: it is free, or the user agrees to replace it. */
async function confirmDestination(destination: string): Promise<boolean> {
  if (!await pathExists(destination)) { return true; }
  const choice = await vscode.window.showWarningMessage(
    `Replace the existing dictionary ${destination}?`, { modal: true }, 'Replace');
  return choice === 'Replace';
}

/** Asks for one source's field separator; an empty submitted value means Khiops's tab default. */
async function fieldSeparatorFor(sourceName: string): Promise<string | undefined> {
  return vscode.window.showInputBox({
    title: `Field separator for ${sourceName}`,
    prompt: 'Press Return for tabulation, enter S or a space for a space separator, or enter one character.',
    validateInput: fieldSeparatorProblem,
  });
}

/** Tells the user why the creation failed, with the first Khiops error, and logs the whole Khiops output. */
async function reportFailure(
  source: string, failure: Extract<DictionaryCreationResult, { ok: false }>, services: KhiopsServices,
): Promise<void> {
  services.output.appendLine(`[Khiops] Dictionary creation failed for ${source}:`);
  services.output.appendLine(failure.output || failure.reason);

  const [first, ...others] = failure.errors;
  const detail = first === undefined ? failure.reason
    : others.length ? `${first} (${others.length} more in the output)` : first;
  await showErrorWithOutput(services, `Khiops could not create the dictionary: ${detail}`);
}

/** Reports every failed source after a batch and preserves the full output in the shared channel. */
async function reportBatchFailures(
  result: DictionaryBatchCreationResult, services: KhiopsServices,
): Promise<void> {
  for (const { source, failure } of result.failures) {
    services.output.appendLine(`[Khiops] Dictionary creation failed for ${source}:`);
    services.output.appendLine(failure.output || failure.reason);
  }
  if (!result.ok) {
    services.output.appendLine(`[Khiops] Multi-file dictionary creation failed: ${result.reason}`);
  }

  const details = result.failures.map(({ source, failure }) => {
    const [first, ...others] = failure.errors;
    return `${path.basename(source)}: ${first ?? failure.reason}${others.length ? ` (${others.length} more in the output)` : ''}`;
  });
  const reason = !result.ok ? `${result.reason}${details.length ? `; ${details.join('; ')}` : ''}` : details.join('; ');
  await showErrorWithOutput(services, `Khiops could not create all selected dictionaries: ${reason}`);
}

/** The whole command, from the choice of the data file to the opening of the new dictionary. */
async function createFromFile(uri: vscode.Uri | undefined, services: KhiopsServices): Promise<void> {
  const source = await sourceUri(uri);
  if (!source || !await isUsableSource(source)) { return; }

  const destination = dictionaryPathFor(source.fsPath);
  const pathProblem = scenarioPathProblem(source.fsPath, destination);
  if (pathProblem) {
    await vscode.window.showErrorMessage(pathProblem);
    return;
  }

  const binary = await findBinary(source, services);
  if (!binary) { return; }

  const header = await vscode.window.showQuickPick(HEADER_CHOICES, {
    title: 'Does the data file have a header?',
    placeHolder: 'Choose how Khiops should interpret the first line',
  });
  if (!header) { return; }

  const fieldSeparator = await fieldSeparatorFor(path.basename(source.fsPath));
  if (fieldSeparator === undefined || !await confirmDestination(destination)) { return; }

  const result = await vscode.window.withProgress({
    location: vscode.ProgressLocation.Notification,
    title: `Creating dictionary from ${path.basename(source.fsPath)}`,
    cancellable: false,
  }, async () => {
    await services.checkVersion(binary);
    return createDictionary({
      binary,
      source: source.fsPath,
      destination,
      headerLineUsed: header.headerLineUsed,
      fieldSeparator,
      trace: services.trace,
    });
  });
  if (!result.ok) {
    await reportFailure(source.fsPath, result, services);
    return;
  }

  const document = await vscode.workspace.openTextDocument(vscode.Uri.file(destination));
  await vscode.window.showTextDocument(document);
}

/** Builds one combined dictionary from several selected files. */
async function createFromMultipleFiles(sources: vscode.Uri[], services: KhiopsServices): Promise<void> {
  for (const source of sources) {
    if (!await isUsableSource(source)) { return; }
  }

  const sourcePaths = sources.map(source => source.fsPath);
  const destination = path.join(path.dirname(sourcePaths[0]), 'dictionary.kdic');
  const pathProblem = scenarioPathProblem(...sourcePaths, destination);
  if (pathProblem) {
    await vscode.window.showErrorMessage(pathProblem);
    return;
  }

  const binary = await findBinary(sources[0], services);
  if (!binary) { return; }

  const batchSources: DictionaryBatchOptions['sources'] = [];
  for (const source of sources) {
    const header = await vscode.window.showQuickPick(HEADER_CHOICES, {
      title: `Does ${path.basename(source.fsPath)} have a header?`,
      placeHolder: 'Choose how Khiops should interpret the first line',
    });
    if (!header) { return; }
    const fieldSeparator = await fieldSeparatorFor(path.basename(source.fsPath));
    if (fieldSeparator === undefined) { return; }
    batchSources.push({ source: source.fsPath, headerLineUsed: header.headerLineUsed, fieldSeparator });
  }
  if (!await confirmDestination(destination)) { return; }

  const result = await vscode.window.withProgress({
    location: vscode.ProgressLocation.Notification,
    title: `Creating dictionary from ${sources.length} files`,
    cancellable: false,
  }, async progress => {
    await services.checkVersion(binary);
    return createDictionaries({
      binary,
      sources: batchSources,
      destination,
      trace: services.trace,
      onSourceStarted: source => progress.report({ message: `Creating dictionary from ${path.basename(source)}` }),
    });
  });

  if (result.failures.length) { await reportBatchFailures(result, services); }
  if (!result.ok) {
    if (!result.failures.length) { await reportBatchFailures(result, services); }
    return;
  }

  const document = await vscode.workspace.openTextDocument(vscode.Uri.file(destination));
  await vscode.window.showTextDocument(document);
}

/** Dispatches one source to the existing flow, or multiple Explorer selections to batch creation. */
async function createFromSelection(
  uri: vscode.Uri | undefined, selectedUris: vscode.Uri[] | undefined, services: KhiopsServices,
): Promise<void> {
  const sources = selectedSourceUris(uri, selectedUris);
  if (sources.length > 1) {
    await createFromMultipleFiles(sources, services);
    return;
  }
  await createFromFile(sources[0], services);
}

/** Registers the user-initiated dictionary creation command. */
export function registerDictionaryCreation(context: vscode.ExtensionContext, services: KhiopsServices): void {
  context.subscriptions.push(vscode.commands.registerCommand(
    'kdic.createDictionaryFromFile', async (uri?: vscode.Uri, selectedUris?: vscode.Uri[]) => {
    try {
      await createFromSelection(uri, selectedUris, services);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      services.output.appendLine(`[Khiops] Dictionary creation failed: ${message}`);
      await showErrorWithOutput(services, `Dictionary creation failed: ${message}`);
    }
  }));
}
