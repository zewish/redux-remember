import { describe, it, expect, vi } from 'vitest';
import {
  formatTsCode,
  createTsProgram,
  loadTsEntryFile,
  getTsStatementCode,
  runTsTypeExtractor,
  formatTsDiagnostics,
} from '../../../cli/utils/typescript.ts';
import { RemigrateCliError } from '../../../cli/utils/common.ts';
import ts from 'typescript';
import { DEFAULT_PRETTIER_OPTS } from '../../../cli/config/prettier.ts';

describe('cli/utils/typescript.ts', () => {
  const entryFilePath = '/a/fake/entry/file/path.ts';

  describe('formatTsDiagnostics()', () => {
    it('returns empty string for empty diagnostics', () => {
      const result = formatTsDiagnostics(ts, []);
      expect(result).toBe('');
    });

    it('returns formatted diagnostic messages', () => {
      const sourceCode = 'const x: number = "wrong";';
      const fileName = '/path/to/test.ts';
      const sourceFile = ts.createSourceFile(fileName, sourceCode, ts.ScriptTarget.Latest);

      const diagnostic: ts.Diagnostic = {
        category: ts.DiagnosticCategory.Error,
        code: 2322,
        file: sourceFile,
        start: 18,
        length: 7,
        messageText: 'Type string is not assignable to type number',
      };

      const result = formatTsDiagnostics(ts, [diagnostic]);
      expect(result).toContain(fileName);
      expect(result).toContain(diagnostic.messageText);
      expect(result).toContain(diagnostic.code);
    });
  });

  describe('formatTsCode()', () => {
    it('formats code using prettier', async () => {
      expect(await formatTsCode({
        code: 'type X={foo:string,bar:"bla"}',
        prettierOptions: DEFAULT_PRETTIER_OPTS,
      })).toBe(`type X = { foo: string; bar: 'bla' };\n`);
    });
  });

  describe('createTsProgram()', () => {
    it('creates a TypeScript program with custom readFile', () => {
      const readFileSpy = vi.fn().mockReturnValue('export type Test = string;');
      const program = createTsProgram({
        ts,
        entryFilePath,
        options: {},
        readFile: readFileSpy,
      });

      expect(program).toBeDefined();
      expect(readFileSpy).toHaveBeenCalled();
    });

    it('creates a TypeScript program with default readFile', () => {
      expect(createTsProgram({
        ts,
        entryFilePath,
        options: { strict: true },
      }).getCompilerOptions().strict).toBe(true);
    });
  });

  describe('loadTsEntryFile()', () => {
    it('loads and returns source file when valid', () => {
      const program = createTsProgram({
        ts,
        entryFilePath,
        options: {},
        readFile: () => 'export type Test = string;',
      });

      expect(
        loadTsEntryFile(ts, program, entryFilePath).fileName
      ).toBe(entryFilePath);
    });

    it('throws an error when source file does not exist', () => {
      const nonExistentPath = '/bla/bla/non/existent/file.ts';
      const program = createTsProgram({
        ts,
        entryFilePath,
        options: {},
        readFile: () => 'export type Test = string;',
      });

      expect(() => loadTsEntryFile(ts, program, nonExistentPath)).toThrow(
        new RemigrateCliError(`Source file not found: ${nonExistentPath}`)
      );
    });

    it('throws an error when there are type errors', () => {
      const program = createTsProgram({
        ts,
        entryFilePath,
        options: {},
        readFile: () => 'const x: number = "not a number";',
      });

      expect(() => loadTsEntryFile(ts, program, entryFilePath)).toThrow(RemigrateCliError);
      expect(() => loadTsEntryFile(ts, program, entryFilePath)).toThrow(
        'Type resolution failed:'
      );
    });
  });

  describe('getTsStatementCode()', () => {
    const createProgram = (readFile: () => string) => createTsProgram({
        ts,
        entryFilePath,
        options: {},
        readFile
      })

    it('extracts type alias code from program', () => {
      const result = getTsStatementCode({
        ts,
        program: createProgram(() => 'export type MyType = { foo: string; bar: number };'),
        entryFilePath,
        statementName: 'MyType',
      });

      expect(result).toContain('foo: string');
      expect(result).toContain('bar: number');
    });

    it('writes out any return types', () => {
      const result = getTsStatementCode({
        ts,
        program: createProgram(() => 'export type MyType = { fn: (x: any) => any };'),
        entryFilePath,
        statementName: 'MyType',
      });

      expect(result).toContain('fn: (x: any) => any;');
    });

    it('throws RemigrateCliError when type alias not found', () => {
      expect(() => getTsStatementCode({
        ts,
        program: createProgram(() => 'export type MyType = string;'),
        entryFilePath,
        statementName: 'NonExistent',
      })).toThrow(new RemigrateCliError('TypeScript node "NonExistent" not found'));
    });
  });

  describe('runTsTypeExtractor()', () => {
    const tsCompilerOptions: ts.CompilerOptions = {
      skipLibCheck: true,
      // Set explicitly: the default changed to true in TypeScript 6
      strict: false,
    };

    it('extracts and formats type when prettierOptions provided', async () => {
      const result = await runTsTypeExtractor({
        ts,
        entryFilePath,
        getEntryFileContents: () => 'export type Result = { id: number; name: string };',
        extractResultType: 'Result',
        tsCompilerOptions: tsCompilerOptions,
        prettierOptions: DEFAULT_PRETTIER_OPTS,
      });

      expect(result).toContain('id: number');
      expect(result).toContain('name: string');
    });

    it.each([
      ['index signatures', '{ [x: string]: { title: string } }', `{ [x: string]: { title: string } }`],
      ['optional properties', '{ id?: number }', `{ id?: number }`],
      ['readonly properties', '{ readonly id: number }', `{ readonly id: number }`],
      ['unions', '{ a: string } | { b: number }', `{ a: string } | { b: number }`],
    ])('formats types with %s', async (_, type, expected) => {
      expect(await runTsTypeExtractor({
        ts,
        entryFilePath,
        getEntryFileContents: () => `export type Result = ${type};`,
        extractResultType: 'Result',
        tsCompilerOptions: tsCompilerOptions,
        prettierOptions: DEFAULT_PRETTIER_OPTS,
      })).toBe(expected);
    });

    it('formats types that prettier breaks after "="', async () => {
      const members = Array.from({ length: 5 }, (_, i) => `{ someLongPropertyName${i}: string }`);

      expect(await runTsTypeExtractor({
        ts,
        entryFilePath,
        getEntryFileContents: () => `export type Result = ${members.join(' | ')};`,
        extractResultType: 'Result',
        tsCompilerOptions: tsCompilerOptions,
        prettierOptions: DEFAULT_PRETTIER_OPTS,
      })).toBe(members.map((member) => `| ${member}`).join('\n  '));
    });

    it('extracts type without formatting when prettierOptions undefined', async () => {
      expect(await runTsTypeExtractor({
        ts,
        entryFilePath,
        getEntryFileContents: () => 'export type Result = { active: boolean };',
        extractResultType: 'Result',
        tsCompilerOptions: tsCompilerOptions,
        prettierOptions: undefined,
      })).toContain('active: boolean');
    });

    it('ignores noUnusedLocals: the result type is never used', async () => {
      expect(await runTsTypeExtractor({
        ts,
        entryFilePath,
        getEntryFileContents: () => 'export {}; type Result = { active: boolean };',
        extractResultType: 'Result',
        tsCompilerOptions: {
          ...tsCompilerOptions,
          noUnusedLocals: true
        },
        prettierOptions: undefined,
      })).toContain('active: boolean');
    });

    it('uses original file contents when not entry file', async () => {
      expect(await runTsTypeExtractor({
        ts,
        entryFilePath,
        getEntryFileContents: (contents) => {
          expect(contents).toBe('');
          return 'export type Result = string;';
        },
        extractResultType: 'Result',
        tsCompilerOptions: tsCompilerOptions,
        prettierOptions: undefined,
      })).toBe('string');
    });
  });
});
