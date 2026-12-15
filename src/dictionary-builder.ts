/**
 * Creating dictionaries from data files: the Khiops scenarios that build them, and safe publication
 * of single or combined results only after successful runs.
 *
 * Free of any VS Code dependency.
 */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { execKhiops, withTemporaryDirectory, type KhiopsProcessResult, type Trace } from './khiops-runner';
import { khiopsErrorMessages } from './khiops-validation';

const CREATION_TIMEOUT_MS = 120_000;

/** How a creation ended. On failure, `reason` says why, and `errors` holds the errors Khiops printed. */
export type DictionaryCreationResult =
  | { ok: true }
  | { ok: false; reason: string; output: string; errors: string[] };

/** Header and field-separator choices for one data source; an empty separator leaves tabulation as Khiops's default. */
export interface DictionarySourceOptions {
  headerLineUsed: boolean;
  fieldSeparator: string;
}

/** A source file and the choices to use for its dictionary. */
export interface DictionaryBatchSource extends DictionarySourceOptions {
  source: string;
}

/** Inputs for building one dictionary. */
export interface DictionaryCreationOptions extends DictionarySourceOptions {
  binary: string;
  source: string;
  destination: string;
  trace: Trace;
}

/** Options for a batch run, including a callback when each source starts. */
export interface DictionaryBatchOptions {
  binary: string;
  sources: DictionaryBatchSource[];
  destination: string;
  trace: Trace;
  onSourceStarted?: (source: string) => void;
}

/** Returns a validation message for an invalid separator, or undefined when it can be used. */
export function fieldSeparatorProblem(separator: string): string | undefined {
  if (/[\r\n]/.test(separator)) { return 'A field separator cannot contain a carriage return or line feed.'; }
  if (Array.from(separator).length > 1) { return 'Enter one character for the field separator.'; }
  return undefined;
}

type DictionarySourceFailure = {
  source: string;
  failure: Extract<DictionaryCreationResult, { ok: false }>;
};

/** Result of building dictionaries for a batch; failures are retained even when other sources succeed. */
export type DictionaryBatchCreationResult =
  | { ok: true; failures: DictionarySourceFailure[] }
  | { ok: false; reason: string; failures: DictionarySourceFailure[] };

function failure(reason: string, output = '', errors: string[] = []): DictionaryCreationResult {
  return { ok: false, reason, output, errors };
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Why none of `paths` can go in a Khiops scenario, which has one command per line, or undefined when
 * they all can.
 */
export function scenarioPathProblem(...paths: string[]): string | undefined {
  return paths.some(value => /[\r\n]/.test(value))
    ? 'Paths containing a carriage return or line feed cannot be used in a Khiops scenario.'
    : undefined;
}

/** Returns the dictionary path beside a source data file. */
export function dictionaryPathFor(source: string): string {
  const extension = path.extname(source);
  return source.slice(0, source.length - extension.length) + '.kdic';
}

/** Builds the Khiops scenario that creates a dictionary from a data table. */
export function buildCreationScenario(
  source: string, destination: string, { headerLineUsed, fieldSeparator }: DictionarySourceOptions,
): string {
  const scenarioSeparator = fieldSeparator === ' ' ? 'S' : fieldSeparator;
  return [
    'ClassManagement.ManageClasses',
    'BuildClassDefButton',
    `SourceDataTable.DatabaseSpec.Data.DatabaseName ${source}`,
    `SourceDataTable.DatabaseSpec.Data.HeaderLineUsed ${headerLineUsed}`,
    ...(scenarioSeparator ? [`SourceDataTable.DatabaseSpec.Data.FieldSeparator ${scenarioSeparator}`] : []),
    'BuildClassDef',
    'OK',
    'Exit',
    `ClassFileName ${destination}`,
    'OK',
    'Exit',
    'Exit',
    'OK',
  ].join('\n');
}

/**
 * Why a run did not produce a usable dictionary, or undefined when it did.
 * A process that did not start or was killed comes first, then the errors Khiops printed
 * (whatever the exit status), then a failing exit status, then a missing dictionary file.
 */
function runFailure(run: KhiopsProcessResult, dictionary: string): DictionaryCreationResult | undefined {
  const { output, error } = run;
  const errors = khiopsErrorMessages(output);
  if (error && (error.killed || typeof error.code !== 'number')) {
    return failure(`Khiops could not complete: ${error.message}`, output, errors);
  }
  if (errors.length) { return failure('Khiops reported errors.', output, errors); }
  if (error) { return failure(`Khiops exited unsuccessfully: ${error.message}`, output); }
  if (!fs.existsSync(dictionary)) { return failure('Khiops did not produce a dictionary.', output); }
  return undefined;
}

/**
 * Replaces `destination` by `dictionary`. The copy goes through a staging folder beside the destination
 * and is renamed over it, so a failure at any step leaves an existing destination as it was.
 */
function publish(dictionary: string, destination: string): Promise<void> {
  return withTemporaryDirectory(path.dirname(destination), '.kdic-create-', async staging => {
    const staged = path.join(staging, 'dictionary.kdic');
    fs.copyFileSync(dictionary, staged, fs.constants.COPYFILE_EXCL);
    if (fs.existsSync(destination)) { fs.accessSync(destination, fs.constants.W_OK); }
    fs.renameSync(staged, destination);
  });
}

/** Separates Khiops's generated version line from a dictionary without changing its body. */
function splitKhiopsVersionLine(dictionary: Buffer): { versionLine: Buffer | undefined; body: Buffer } {
  const lineEnd = dictionary.indexOf(0x0a);
  const firstLineEnd = lineEnd === -1 ? dictionary.length : lineEnd;
  const firstLine = dictionary.subarray(0, firstLineEnd).toString('utf8').replace(/\r$/, '');
  if (!firstLine.startsWith('#Khiops ')) { return { versionLine: undefined, body: dictionary }; }
  const bodyStart = lineEnd === -1 ? dictionary.length : lineEnd + 1;
  return { versionLine: dictionary.subarray(0, bodyStart), body: dictionary.subarray(bodyStart) };
}

/** Builds in a temporary directory, then replaces the destination only on success. */
export async function createDictionary({
  binary, source, destination, headerLineUsed, fieldSeparator, trace,
}: DictionaryCreationOptions): Promise<DictionaryCreationResult> {
  const separatorProblem = fieldSeparatorProblem(fieldSeparator);
  if (separatorProblem) { return failure(separatorProblem); }

  const problem = scenarioPathProblem(source, destination, os.tmpdir());
  if (problem) { return failure(problem); }

  try {
    return await withTemporaryDirectory(os.tmpdir(), 'kdic-create-', async directory => {
      const dictionary = path.join(directory, 'dictionary.kdic');
      trace(`[Khiops] Source: ${source}`);
      trace(`[Khiops] Destination: ${destination}`);
      const scenario = buildCreationScenario(source, dictionary, { headerLineUsed, fieldSeparator });
      const run = await execKhiops(binary, directory, scenario, CREATION_TIMEOUT_MS, trace);

      const failed = runFailure(run, dictionary);
      if (failed) { return failed; }
      try {
        await publish(dictionary, destination);
        return { ok: true };
      } catch (error) {
        return failure(`Unable to create dictionary ${destination}: ${errorText(error)}`, run.output);
      }
    });
  } catch (error) {
    return failure(`Unable to create dictionary ${destination}: ${errorText(error)}`);
  }
}

/**
 * Builds each source independently and publishes a combined dictionary only if at least one succeeds.
 * If every run fails, the destination is left untouched.
 */
export async function createDictionaries({
  binary, sources, destination, trace, onSourceStarted,
}: DictionaryBatchOptions): Promise<DictionaryBatchCreationResult> {
  if (!sources.length) {
    return { ok: false, reason: 'No data files were selected.', failures: [] };
  }
  for (const source of sources) {
    const problem = fieldSeparatorProblem(source.fieldSeparator);
    if (problem) { return { ok: false, reason: `Invalid field separator for ${source.source}: ${problem}`, failures: [] }; }
  }
  const problem = scenarioPathProblem(...sources.map(({ source }) => source), destination, os.tmpdir());
  if (problem) { return { ok: false, reason: problem, failures: [] }; }

  try {
    return await withTemporaryDirectory(os.tmpdir(), 'kdic-create-', async directory => {
      const dictionaries: string[] = [];
      const failures: DictionarySourceFailure[] = [];
      for (const [index, item] of sources.entries()) {
        const dictionary = path.join(directory, `dictionary-${index}.kdic`);
        let result: DictionaryCreationResult;
        onSourceStarted?.(item.source);
        try {
          result = await createDictionary({ ...item, binary, destination: dictionary, trace });
        } catch (error) {
          result = failure(`Unable to create dictionary from ${item.source}: ${errorText(error)}`);
        }
        if (result.ok) { dictionaries.push(dictionary); }
        else { failures.push({ source: item.source, failure: result }); }
      }

      if (!dictionaries.length) {
        return { ok: false, reason: 'Khiops could not create a dictionary from any selected source.', failures };
      }

      try {
        const parts: Buffer[] = [];
        let versionLine: Buffer | undefined;
        for (const dictionary of dictionaries) {
          const separated = splitKhiopsVersionLine(fs.readFileSync(dictionary));
          versionLine ??= separated.versionLine;
          const previous = parts[parts.length - 1];
          if (previous?.length && previous[previous.length - 1] !== 0x0a) { parts.push(Buffer.from('\n')); }
          parts.push(separated.body);
        }
        if (versionLine && parts.some(part => part.length)) {
          if (versionLine[versionLine.length - 1] !== 0x0a) { versionLine = Buffer.concat([versionLine, Buffer.from('\n')]); }
          parts.unshift(versionLine);
        }
        const combined = path.join(directory, 'combined.kdic');
        fs.writeFileSync(combined, Buffer.concat(parts));
        await publish(combined, destination);
        return { ok: true, failures };
      } catch (error) {
        return { ok: false, reason: `Unable to create dictionary ${destination}: ${errorText(error)}`, failures };
      }
    });
  } catch (error) {
    return { ok: false, reason: `Unable to create dictionary ${destination}: ${errorText(error)}`, failures: [] };
  }
}
