import type { RemigrateOptions } from './config/index.ts';
import { createTsProgram, loadTsEntryFile } from './utils/typescript.ts';
import { log } from './utils/common.ts';

export const validate = ({ ts, storagePath, tsCompilerOptions }: Pick<
  RemigrateOptions,
  'ts' | 'storagePath' | 'tsCompilerOptions'
>) => {
  const entryFilePath = `${storagePath}/index.ts`;
  const program = createTsProgram({
    ts,
    entryFilePath,
    options: tsCompilerOptions
  });

  loadTsEntryFile(ts, program, entryFilePath);
  log.success('Migrations valid');
};
