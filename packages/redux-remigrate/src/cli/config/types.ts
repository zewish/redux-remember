import type { Options as PrettierOptions } from 'prettier';
import type ts from 'typescript';
import type { RemigrateConfig } from '../../types.ts';

export type TsImportExtension = '.js' | '.ts' | '';

export type TsApi = typeof ts;

export type RemigrateOptions = Omit<RemigrateConfig, 'tsconfigPath' | 'prettierrcPath'> & {
  ts: TsApi;
  tsCompilerOptions: ts.CompilerOptions;
  prettierOptions: PrettierOptions;
  tsImportExtension: TsImportExtension;
};
