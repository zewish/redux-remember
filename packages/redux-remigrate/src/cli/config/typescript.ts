import type { CompilerOptions } from 'typescript';
import path from 'node:path';
import { formatTsDiagnostics } from '../utils/typescript.ts';
import { RemigrateCliError } from '../utils/common.ts';
import type { TsApi, TsImportExtension } from './types.ts';

const TS6_PACKAGE = '@typescript/typescript6';

export const loadTs = async (
  importModule = (id: string) => import(id)
): Promise<TsApi> => {
  const ts: TsApi = (await importModule('typescript')).default;

  if (parseInt(ts.version, 10) < 7) {
    return ts;
  }

  let ts6: TsApi;
  try {
    ts6 = (await importModule(TS6_PACKAGE)).default;
  } catch {
    throw new RemigrateCliError(
      `TypeScript ${ts.version} is not supported yet. Install the TypeScript 6 compatibility package, `
      + `remigrate then uses it automatically:\n  npm i -D ${TS6_PACKAGE}`
    );
  }

  return ts6;
};

export const loadTsCompilerOpts = (ts: TsApi, tsconfigPath: string | undefined): CompilerOptions => {
  const cfgPath = ts.findConfigFile(
    process.cwd(),
    ts.sys.fileExists,
    tsconfigPath
  );

  if (!cfgPath) {
    throw new RemigrateCliError('No tsconfig.json found - check the "tsconfigPath" option');
  }

  const configFile = ts.readConfigFile(
    cfgPath,
    ts.sys.readFile
  );

  if (configFile.error) {
    throw new RemigrateCliError(
      `Failed to read tsconfig:\n${formatTsDiagnostics(ts, [configFile.error])}`
    );
  }

  const cmdLine = ts.parseJsonConfigFileContent(
    configFile.config,
    ts.sys,
    path.dirname(cfgPath)
  );

  if (cmdLine.errors.length > 0) {
    throw new RemigrateCliError(
      `Failed to parse tsconfig:\n${formatTsDiagnostics(ts, cmdLine.errors)}`
    );
  }

  return cmdLine.options;
};

export const getTsImportExtension = (ts: TsApi, options: CompilerOptions): TsImportExtension => {
  if (options.moduleResolution! >= ts.ModuleResolutionKind.Node16) {
    return options.allowImportingTsExtensions
      ? '.ts'
      : '.js';
  }

  return options.module! >= ts.ModuleKind.ES2015
    ? '.js'
    : '';
};
