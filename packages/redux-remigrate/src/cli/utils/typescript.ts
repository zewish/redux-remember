import process from 'node:process';
import type { CompilerOptions, Diagnostic, Program, SourceFile } from 'typescript';
import { format, type Options as PrettierOptions } from 'prettier';
import { RemigrateCliError } from './common.ts';
import type { TsApi } from '../config/types.ts';

export const formatTsDiagnostics = (ts: TsApi, diagnostics: readonly Diagnostic[]): string => (
  ts.formatDiagnosticsWithColorAndContext(diagnostics, {
    getCanonicalFileName: (f) => f,
    getCurrentDirectory: () => process.cwd(),
    getNewLine: () => '\n',
  })
);

export const formatTsCode = ({ code, prettierOptions }: {
  code: string;
  prettierOptions: PrettierOptions;
}): Promise<string> => format(
  code,
  prettierOptions
);

export const createTsProgram = ({
  ts,
  entryFilePath,
  options,
  readFile = (filePath, originalReadFile) => originalReadFile(filePath),
}: {
  ts: TsApi,
  entryFilePath: string,
  options: CompilerOptions,
  readFile?: (
    filePath: string,
    originalReadFile: (fileName: string) => string | undefined
  ) => string | undefined,
}): Program => {
  const compilerHost = ts.createCompilerHost(options, true);
  const originalReadFile = compilerHost.readFile;

  compilerHost.readFile = (filePath) => readFile(
    filePath,
    originalReadFile
  );

  return ts.createProgram(
    [entryFilePath],
    options,
    compilerHost,
  );
};

export const loadTsEntryFile = (
  ts: TsApi,
  program: Program,
  entryFilePath: string
): SourceFile => {
  const sourceFile = program.getSourceFile(entryFilePath);

  if (!sourceFile) {
    throw new RemigrateCliError(`Source file not found: ${entryFilePath}`);
  }

  const diagnostics = formatTsDiagnostics(
    ts,
    [ ...program.getSyntacticDiagnostics(), ...program.getSemanticDiagnostics() ]
    .filter(({ category }) => category === ts.DiagnosticCategory.Error)
  );

  if (diagnostics.length > 0) {
    throw new RemigrateCliError(`Type resolution failed:\n${diagnostics}`);
  }

  return sourceFile;
};

export const getTsStatementCode = ({ ts, program, entryFilePath, statementName }: {
  ts: TsApi,
  program: Program,
  entryFilePath: string,
  statementName: string
}): string => {
  const entry = loadTsEntryFile(ts, program, entryFilePath);
  const resultNode = entry.statements.find((statement) => (
    ts.isTypeAliasDeclaration(statement) && statement.name.text === statementName
  ));

  if (!resultNode) {
    throw new RemigrateCliError(`TypeScript node "${statementName}" not found`);
  }

  const typeChecker = program.getTypeChecker();
  return typeChecker.typeToString(
    typeChecker.getTypeAtLocation(resultNode),
    undefined,
    // All flags except SuppressAnyReturnType, which prints `() => any` as `() =>` (invalid code)
    ts.TypeFormatFlags.NodeBuilderFlagsMask & ~ts.TypeFormatFlags.SuppressAnyReturnType,
  );
};

export const runTsTypeExtractor = async ({
  ts,
  entryFilePath,
  getEntryFileContents,
  extractResultType,
  tsCompilerOptions,
  prettierOptions,
}: {
  ts: TsApi;
  entryFilePath: string;
  getEntryFileContents: (contents: string) => string;
  extractResultType: string;
  tsCompilerOptions: CompilerOptions;
  prettierOptions: PrettierOptions | undefined;
}): Promise<string> => {
  const program = createTsProgram({
    ts,
    entryFilePath,
    // The result type is never used, which is an error with noUnusedLocals
    options: {
      ...tsCompilerOptions,
      noUnusedLocals: false
    },
    readFile(filePath, originalReadFile) {
      const contents = originalReadFile(filePath);

      if (filePath === entryFilePath) {
        return getEntryFileContents(contents ?? '');
      }

      return contents;
    }
  });

  const code = getTsStatementCode({
    ts,
    program,
    entryFilePath,
    statementName: extractResultType
  });

  if (!prettierOptions) {
    return code;
  }

  const formatted = await formatTsCode({
    prettierOptions,
    code: `type __REDUX_REMIGRATE__Format = ${code}`,
  });

  return formatted
    .replace(/^type __REDUX_REMIGRATE__Format =\s*/, '')
    .replace(/;?\s*$/, '');
};
