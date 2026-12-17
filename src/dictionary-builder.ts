/**
 * Creating dictionaries from data files: the Khiops scenarios that build them, and safe publication
 * of single or combined results only after successful runs.
 *
 * Free of any VS Code dependency.
 */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { execKhiops, runKhiops, withTemporaryDirectory, type Trace } from './khiops-runner';
import { classifyKhiopsRun, type KhiopsCheck } from './khiops-validation';

const CREATION_TIMEOUT_MS = 120_000;

/** Replacement is possible only with the user's explicit authorization. */
export type Publication = 'exclusive' | 'replace';

/** One or more ordered sources, with one publication decision for the final destination. */
interface DictionaryCreationOptions {
  binary: string;
  sources: string[];
  destination: string;
  publication: Publication;
  trace: Trace;
  onSourceStarted?: (source: string) => void;
}

/** A generation failure stays attributable to its source even if a later batch check also fails. */
interface DictionarySourceFailure {
  source: string;
  reason: string;
  output?: string;
}

/** Publication success is separate from the failures of individual sources. */
export type DictionaryCreationResult =
  | { ok: true; failures: DictionarySourceFailure[] }
  | { ok: false; reason: string; output?: string; failures: DictionarySourceFailure[] };

/** Describe a filesystem or setup exception without hiding its cause. */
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

/** Builds the Khiops scenario that detects a data table's format and creates its dictionary. */
export function buildCreationScenario(source: string, destination: string): string {
  return [
    'ClassManagement.ManageClasses',
    'BuildClassDefButton',
    `SourceDataTable.DatabaseSpec.Data.DatabaseName ${source}`,
    'SourceDataTable.DatabaseSpec.Data.DatabaseFormatDetector.DetectFileFormat',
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

/** Keep notifications short; the output channel has the other errors. */
function failureReason(check: Exclude<KhiopsCheck, { verdict: 'accepts' }>): string {
  if (check.verdict === 'unknown') { return check.reason; }
  const [first, ...others] = check.errors;
  return others.length ? `${first} (${others.length} more in the output)` : first;
}

/** Run independently per source, never treating a file left by a failing process as usable. */
async function generate(
  { binary, trace }: DictionaryCreationOptions, source: string, dictionary: string,
): Promise<DictionarySourceFailure | undefined> {
  trace(`[Khiops] Source: ${source}`);
  try {
    const scenario = buildCreationScenario(source, dictionary);
    const run = await execKhiops(binary, path.dirname(dictionary), scenario, { timeout: CREATION_TIMEOUT_MS, trace });
    const check = classifyKhiopsRun(run);
    if (check.verdict !== 'accepts') {
      return { source, reason: failureReason(check), output: check.output };
    }
    if (!fs.existsSync(dictionary)) {
      return { source, reason: 'Khiops did not produce a dictionary.', output: check.output };
    }
    return undefined;
  } catch (error) {
    return { source, reason: errorText(error) };
  }
}

/**
 * Stage complete bytes on the destination filesystem. Linking creates a new name atomically or fails:
 * checking existence before a rename would still allow an unapproved overwrite.
 */
function publish(dictionary: string, destination: string, publication: Publication): Promise<void> {
  return withTemporaryDirectory(path.dirname(destination), '.kdic-create-', async staging => {
    const staged = path.join(staging, 'dictionary.kdic');
    fs.copyFileSync(dictionary, staged, fs.constants.COPYFILE_EXCL);
    if (publication !== 'replace') {
      fs.linkSync(staged, destination);
      return;
    }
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

/** Join generated bytes in selection order, retaining only the first version line. */
function assemble(dictionaries: string[], combined: string): void {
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
  fs.writeFileSync(combined, Buffer.concat(parts));
}

/** A single source passes through unchanged. Every batch, even with one survivor, must reload cleanly. */
export async function createDictionaries(options: DictionaryCreationOptions): Promise<DictionaryCreationResult> {
  const { binary, sources, destination, publication, trace } = options;
  const failures: DictionarySourceFailure[] = [];
  if (!sources.length) { return { ok: false, reason: 'No data files were selected.', failures }; }
  const problem = scenarioPathProblem(...sources, destination, os.tmpdir());
  if (problem) { return { ok: false, reason: problem, failures }; }

  trace(`[Khiops] Destination: ${destination}`);
  try {
    return await withTemporaryDirectory(os.tmpdir(), 'kdic-create-', async directory => {
      const dictionaries: string[] = [];
      for (const [index, source] of sources.entries()) {
        const dictionary = path.join(directory, `dictionary-${index}.kdic`);
        options.onSourceStarted?.(source);
        const failure = await generate(options, source, dictionary);
        if (failure) { failures.push(failure); }
        else { dictionaries.push(dictionary); }
      }
      if (!dictionaries.length) {
        return { ok: false, reason: 'Khiops could not create a dictionary from any selected source.', failures };
      }

      let result = dictionaries[0];
      if (sources.length > 1) {
        result = path.join(directory, 'combined.kdic');
        assemble(dictionaries, result);
        const check = await runKhiops(binary, result, trace);
        if (check.verdict !== 'accepts') {
          const reason = `Cannot load combined dictionary: ${failureReason(check)}`;
          return { ok: false, reason, output: check.output, failures };
        }
      }
      await publish(result, destination, publication);
      return { ok: true, failures };
    });
  } catch (error) {
    return { ok: false, reason: `Unable to create dictionary ${destination}: ${errorText(error)}`, failures };
  }
}
