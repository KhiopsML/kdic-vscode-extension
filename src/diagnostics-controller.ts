/**
 * Diagnostics for `.kdic` documents, from two sources:
 *
 *  - the built-in validator (collection `kdic`): while editing, debounced, on the editor text;
 *  - the native Khiops parser (collection `khiops`): after a save, when a Khiops
 *    binary is available and the built-in validator found no error.
 *
 * A file holding isolated carriage returns is not validated by the built-in
 * validator, because VS Code turns them into line breaks and the editor text no
 * longer matches the file (see carriage-returns.ts). Khiops still checks it.
 */
import * as vscode from 'vscode';
import { fileHasLoneCarriageReturn } from './carriage-returns';
import { findKhiopsBinary, runKhiops, type Trace } from './khiops-runner';
import { warnWithOutput, type KhiopsServices } from './khiops-services';
import { parseKhiopsErrorLocations } from './khiops-validation';
import { RULE_MAPS } from './rule-maps';
import { Severity, validate } from './validator';

/** Delay between the last keystroke and the built-in validation. */
const VALIDATE_DEBOUNCE_MS = 300;

/** Also recognize untitled documents assigned the KDIC language. */
const isKdic = (document: vscode.TextDocument): boolean => document.languageId === 'kdic';

/** Read the current configuration rather than capturing it at activation. */
const settings = (): vscode.WorkspaceConfiguration => vscode.workspace.getConfiguration('kdic');

/** Owns the two collections and all pending validation work for one activation. */
export class DiagnosticsController implements vscode.Disposable {
  private readonly builtIn = vscode.languages.createDiagnosticCollection('kdic');
  private readonly khiops = vscode.languages.createDiagnosticCollection('khiops');
  private readonly disposables: vscode.Disposable[] = [];
  private readonly output: vscode.OutputChannel;
  private readonly trace: Trace;
  private readonly checkVersion: KhiopsServices['checkVersion'];

  /** The Khiops executable, or undefined when native validation is disabled or Khiops is not installed. */
  private khiopsPath: string | undefined;
  private nativeRevision = 0;
  /** Khiops runs one document at a time: each run waits for the previous one. */
  private nativeQueue: Promise<void> = Promise.resolve();

  private readonly validateTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly saveReasons = new Map<string, vscode.TextDocumentSaveReason>();
  /** Documents whose file holds isolated carriage returns: no built-in diagnostics for them. */
  private readonly withCarriageReturns = new Set<string>();
  /** Latest file check of each document, so that a slow, outdated check cannot overwrite a newer one. */
  private readonly fileChecks = new Map<string, number>();

  constructor({ output, trace, checkVersion }: KhiopsServices) {
    this.output = output;
    this.trace = trace;
    this.checkVersion = checkVersion;
    if (this.debugTracesEnabled()) { this.output.show(true); }
    this.refreshKhiops();

    const workspace = vscode.workspace;
    this.disposables.push(
      this.builtIn, this.khiops,
      workspace.onWillSaveTextDocument(event => {
        if (isKdic(event.document)) { this.saveReasons.set(event.document.uri.toString(), event.reason); }
      }),
      workspace.onDidOpenTextDocument(document => { if (isKdic(document)) { void this.checkFile(document); } }),
      workspace.onDidChangeTextDocument(event => { if (isKdic(event.document)) { this.onChange(event); } }),
      workspace.onDidSaveTextDocument(document => { if (isKdic(document)) { void this.onSave(document); } }),
      workspace.onDidCloseTextDocument(document => this.onClose(document)),
      workspace.onDidChangeConfiguration(event => this.onConfigurationChange(event)),
    );
    this.checkOpenDocuments();
  }

  /** Invalidate in-flight disk checks and native runs before releasing their collections. */
  dispose(): void {
    this.khiopsPath = undefined;
    this.fileChecks.clear();
    for (const timer of this.validateTimers.values()) { clearTimeout(timer); }
    this.disposables.forEach(disposable => disposable.dispose());
  }

  // ─────────────────────────── Settings ──────────────────────────────────────

  /** Debugging controls traces, not execution warnings. */
  private debugTracesEnabled(): boolean {
    return settings().get<boolean>('enableDebugTraces', false);
  }

  /** Locates the Khiops binary according to the settings; without one, only built-in diagnostics remain. */
  private refreshKhiops(): void {
    this.nativeRevision++;
    const enabled = settings().get<boolean>('enableKhiopsValidation', true);
    this.khiopsPath = enabled ? findKhiopsBinary(settings().get<string>('khiopsPath', ''), this.trace) : undefined;
    this.trace(`[Khiops] Runtime config: enableKhiopsValidation=${enabled}, useKhiops=${Boolean(this.khiopsPath)}`);

    if (!this.khiopsPath) { this.khiops.clear(); }
    if (enabled && !this.khiopsPath) {
      void vscode.window.showWarningMessage(
        'Khiops binary not found. Using built-in validation. Set "kdic.khiopsPath" in settings.');
    }
  }

  /** Refresh native availability without revalidating documents or simulating a save. */
  private onConfigurationChange(event: vscode.ConfigurationChangeEvent): void {
    if (event.affectsConfiguration('kdic.enableDebugTraces') && this.debugTracesEnabled()) {
      this.output.show(true);
      this.trace('[Khiops] Debug traces enabled');
    }
    if (event.affectsConfiguration('kdic.enableKhiopsValidation') || event.affectsConfiguration('kdic.khiopsPath')) {
      this.refreshKhiops();
    }
  }

  // ─────────────────────────── Built-in validation ───────────────────────────

  /** Documents already open at activation will not emit another open event. */
  private checkOpenDocuments(): void {
    for (const document of vscode.workspace.textDocuments.filter(isKdic)) { void this.checkFile(document); }
  }

  /**
   * Looks for isolated carriage returns in the document's file, then validates the document
   * and returns its diagnostics (undefined if the document closed or a newer check took over).
   * Done when the document opens, is saved, or has its content replaced from disk: the only
   * times the file can differ from what was last checked.
   */
  private async checkFile(document: vscode.TextDocument): Promise<vscode.Diagnostic[] | undefined> {
    const key = document.uri.toString();
    const check = (this.fileChecks.get(key) ?? 0) + 1;
    this.fileChecks.set(key, check);

    const found = await fileHasLoneCarriageReturn(document.uri);
    if (document.isClosed || this.fileChecks.get(key) !== check) { return undefined; }
    if (found) {
      this.trace(`[Khiops] Isolated carriage returns in ${document.fileName}: built-in validation is off for it`);
      this.withCarriageReturns.add(key);
    } else {
      this.withCarriageReturns.delete(key);
    }
    return this.validateBuiltIn(document);
  }

  /**
   * Publishes the built-in diagnostics of a document and returns them.
   * A document whose file holds isolated carriage returns gets none.
   */
  private validateBuiltIn(document: vscode.TextDocument): vscode.Diagnostic[] {
    if (this.withCarriageReturns.has(document.uri.toString())) {
      this.builtIn.delete(document.uri);
      return [];
    }
    // The line being typed on may legitimately lack its `;`.
    const editor = vscode.window.activeTextEditor;
    const cursorLine = editor?.document === document ? editor.selection.active.line : undefined;

    const diagnostics = validate(document, RULE_MAPS, cursorLine).map(found => {
      const diagnostic = new vscode.Diagnostic(
        new vscode.Range(found.line, found.col, found.line, found.endCol),
        found.message,
        found.severity === Severity.Error ? vscode.DiagnosticSeverity.Error : vscode.DiagnosticSeverity.Warning,
      );
      diagnostic.source = 'kdic';
      return diagnostic;
    });
    this.builtIn.set(document.uri, diagnostics);
    return diagnostics;
  }

  /** Debounce built-in checks independently per document; edits never start native checks. */
  private onChange(event: vscode.TextDocumentChangeEvent): void {
    const document = event.document;
    const key = document.uri.toString();

    // A change that leaves the document clean replaces its content from disk (reload, revert, undo to the saved state).
    if (event.contentChanges.length > 0 && !document.isDirty) { void this.checkFile(document); }

    clearTimeout(this.validateTimers.get(key));
    this.validateTimers.set(key, setTimeout(() => {
      this.validateTimers.delete(key);
      this.validateBuiltIn(document);
    }, VALIDATE_DEBOUNCE_MS));
  }

  // ─────────────────────────── Native Khiops validation ──────────────────────

  /**
   * After a save the file is read again before built-in validation is trusted (VS Code rewrote
   * it with ordinary line breaks). Khiops then runs, unless this save is skipped, the document
   * was edited meanwhile, or the built-in validator found errors.
   */
  private async onSave(document: vscode.TextDocument): Promise<void> {
    const key = document.uri.toString();
    const reason = this.saveReasons.get(key);
    this.saveReasons.delete(key);
    const savedVersion = document.version;

    const diagnostics = await this.checkFile(document);
    if (!diagnostics) { return; }

    // Auto-saves can be excluded for very large files. A save with no recorded reason always runs.
    const skipped = !settings().get<boolean>('runKhiopsOnAutoSave', true)
      && reason !== undefined && reason !== vscode.TextDocumentSaveReason.Manual;
    if (skipped) {
      this.trace(`[Khiops] Skip non-manual save (reason=${reason}) for: ${document.fileName}`);
    } else if (document.version === savedVersion) {
      this.runNativeIfClean(document, diagnostics);
    }
  }

  /** Runs Khiops unless the built-in validator already found errors, which Khiops would only repeat. */
  private runNativeIfClean(document: vscode.TextDocument, builtInDiagnostics: readonly vscode.Diagnostic[]): void {
    if (!this.khiopsPath || document.uri.scheme !== 'file') {
      this.khiops.delete(document.uri);
      return;
    }
    if (builtInDiagnostics.some(diagnostic => diagnostic.severity === vscode.DiagnosticSeverity.Error)) {
      this.trace(`[Khiops] Skipped: built-in validation found errors for ${document.fileName}`);
      this.khiops.delete(document.uri);
      return;
    }
    this.trace(`[Khiops] onDidSave: ${document.fileName}`);
    this.runNative(document, this.khiopsPath);
  }

  /** Report a failed check separately: it says nothing about the last published dictionary errors. */
  private warnNativeFailure(file: string, reason: string, output = ''): void {
    this.output.appendLine(`[Khiops] Native validation could not complete for ${file}: ${reason}`);
    if (output) { this.output.appendLine(output); }
    warnWithOutput(this.output, `Native Khiops validation could not complete for ${file}.`);
  }

  /** Queued results and failures expire together, even when a setting changes back to its old value. */
  private runNative(document: vscode.TextDocument, binary: string): void {
    const version = document.version;
    const text = document.getText();
    const revision = this.nativeRevision;
    const isCurrent = (): boolean => !document.isClosed && document.version === version
      && this.nativeRevision === revision && this.khiopsPath === binary;

    this.nativeQueue = this.nativeQueue.then(async () => {
      if (!isCurrent()) { return; }
      await this.checkVersion(binary);
      if (!isCurrent()) { return; }
      const result = await runKhiops(binary, document.uri.fsPath, this.trace);
      if (!isCurrent()) { return; }
      if (result.verdict === 'unknown') {
        this.warnNativeFailure(document.fileName, result.reason, result.output);
        return;
      }

      const locations = result.verdict === 'accepts' ? [] : parseKhiopsErrorLocations(result.output, text);
      const diagnostics = locations.map(({ line, message }) => {
        const diagnostic = new vscode.Diagnostic(
          new vscode.Range(line, 0, line, Number.MAX_SAFE_INTEGER), message, vscode.DiagnosticSeverity.Error);
        diagnostic.source = 'khiops';
        return diagnostic;
      });
      this.trace(`[Khiops] Parsed ${diagnostics.length} diagnostic(s)`);
      this.khiops.set(document.uri, diagnostics);
    }).catch(error => {
      if (isCurrent()) { this.warnNativeFailure(document.fileName, String(error)); }
    });
  }

  /** A later document at the same URI must not inherit pending work or either set of diagnostics. */
  private onClose(document: vscode.TextDocument): void {
    const key = document.uri.toString();
    clearTimeout(this.validateTimers.get(key));
    this.validateTimers.delete(key);
    this.saveReasons.delete(key);
    this.withCarriageReturns.delete(key);
    this.fileChecks.delete(key);
    this.builtIn.delete(document.uri);
    this.khiops.delete(document.uri);
  }
}
