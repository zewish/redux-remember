import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import ts from 'typescript';
import {
  EXTRACT_TYPE_UTILS,
  getTypeExtractorCode,
  extractType,
  extractTypeFromVersionFile,
  extractTypeVersion,
  areTypesDifferent,
} from '../../../cli/utils/type-helper.ts';
import { VERSION_FIELD, VERSION_TYPE_PREFIX } from '../../../cli/utils/version.ts';
import { runTsTypeExtractor } from '../../../cli/utils/typescript.ts';
import { DEFAULT_PRETTIER_OPTS } from '../../../cli/config/prettier.ts';

vi.mock('../../../cli/utils/typescript.ts', async (importOriginal) => ({
  runTsTypeExtractor: vi.fn(
    (await importOriginal<typeof import('../../../cli/utils/typescript.ts')>()).runTsTypeExtractor
  ),
}));

describe('cli/utils/type-helper.ts', () => {
  const tsCompilerOptions: ts.CompilerOptions = { skipLibCheck: true };
  const prettierOptions = DEFAULT_PRETTIER_OPTS;
  const runTsTypeExtractorMock = vi.mocked(runTsTypeExtractor);
  const getTsTypeExtractorCall = () => runTsTypeExtractorMock.mock.calls[0][0];

  afterEach(() => {
    vi.resetAllMocks();
  });

  describe('getTypeExtractorCode()', () => {
    it('returns extractResultType and getEntryFileContents', () => {
      const typeExpression = 'MyType';
      const contents = `type ${typeExpression} = { bla: number }`;
      const { extractResultType, getEntryFileContents } = getTypeExtractorCode(typeExpression);

      const result = getEntryFileContents(contents);
      expect(extractResultType).toBe('__REDUX_REMIGRATE__ExtractResult');
      expect(result).toContain(contents);
      expect(result).toContain(EXTRACT_TYPE_UTILS);
      expect(result).toContain(
        `type __REDUX_REMIGRATE__ExtractResult = __REDUX_REMIGRATE__Extract<${typeExpression}>;`
      );
    });

    it.each([
      ['number', '0 | 1 | 2', '{ value: 0 | 1 | 2 }'],
      ['mixed', `0 | 1 | 'custom'`, `{ value: 0 | 1 | 'custom' }`],
      ['boolean and string', `true | 'auto'`, `{ value: true | 'auto' }`],
      ['nullable string', `'a' | 'b' | null`, `{ value: 'a' | 'b' | null }`],
      ['string', `'a' | 'b'`, `{ value: 'a' | 'b' }`],
    ])('writes out named %s unions instead of their alias name', async (_, alias, expected) => {
      const { getEntryFileContents, extractResultType } = getTypeExtractorCode('{ value: Alias }');

      expect(await runTsTypeExtractor({
        ts,
        entryFilePath: '/a/fake/state.ts',
        getEntryFileContents: () => getEntryFileContents(`type Alias = ${alias};`),
        extractResultType,
        tsCompilerOptions: { ...tsCompilerOptions, strict: true },
        prettierOptions,
      })).toBe(expected);
    });

    it('writes out named unions inside optional fields, arrays, records and nested objects', async () => {
      const { getEntryFileContents, extractResultType } = getTypeExtractorCode(`{
        opt?: Alias;
        arr: Alias[];
        rec: Record<string, Alias>;
        nested: { value: Alias };
      }`);

      expect(await runTsTypeExtractor({
        ts,
        entryFilePath: '/a/fake/state.ts',
        getEntryFileContents: () => getEntryFileContents('type Alias = 0 | 1;'),
        extractResultType,
        tsCompilerOptions: {
          ...tsCompilerOptions,
          strict: true
        },
        prettierOptions,
      })).toBe([
        '{',
        '  opt?: 0 | 1 | undefined;',
        '  arr: Array<0 | 1>;',
        '  rec: { [x: string]: 0 | 1 };',
        '  nested: { value: 0 | 1 };',
        '}',
      ].join('\n'));
    });
  });

  describe('EXTRACT_TYPE_UTILS', () => {
    const DECLARATIONS = `
      export {};

      type S = 'a' | 'b';
      type N = 0 | 1 | 2;

      interface Obj {
        a: string;
        b: number;
      }

      enum StrEnum {
        A = 'a',
        B = 'b'
      }

      enum NumEnum {
        A,
        B
      }

      enum MixedEnum {
        A = 0,
        B = 'b'
      }

      type BrandS = string & {
        __brand: 's'
      };

      type BrandN = number & {
        __brand: 'n'
      };

      declare const brand: unique symbol;
      type SymBrandS = string & {
        readonly [brand]: 'Id'
      };
      type SymBrandN = number & {
        readonly [brand]: 'Cents'
      };

      declare const zBrand: unique symbol;
      type ZodBrand<T extends string> = {
        [zBrand]: { [K in T]: true }
      };

      declare namespace NS {
        export type N = 0 | 1
      }

      interface EntityState<T, Id extends string | number> {
        ids: Id[];
        entities: Record<Id, T>
      }

      class Money {
        amount = 0;
        private currency = 'EUR';
        add(other: Money): Money {
        return other;
        }
      }
    `;

    const baseCompilerOptions: ts.CompilerOptions = {
      skipLibCheck: true,
      types: [],
      lib: ['lib.es2022.d.ts'],
      target: ts.ScriptTarget.ES2022,
    };

    const getOptions = (mode: ts.CompilerOptions) => ({
      ts,
      tsCompilerOptions: { ...baseCompilerOptions, ...mode },
      prettierOptions,
    });

    const run = (
      options: ReturnType<typeof getOptions>,
      entryFilePath: string,
      contents: string,
      typeExpression: string,
    ) => {
      const { getEntryFileContents, extractResultType } = getTypeExtractorCode(typeExpression);

      return runTsTypeExtractor({
        ...options,
        entryFilePath,
        getEntryFileContents: () => getEntryFileContents(contents),
        extractResultType,
      });
    };

    const extract = async (body: string, mode: ts.CompilerOptions) => {
      const options = getOptions(mode);
      const out = await run(
        options,
        '/a/fake/state.ts',
        DECLARATIONS,
        `{ ${body} }`
      );

      const again = await run(
        options,
        '/a/fake/version.ts',
        `export type Out = ${out};`,
        'Out'
      );

      expect(
        await areTypesDifferent(out, again, options),
        'changed on the next create'
      ).toBe(false);

      return out
        .replace(/\s+/g, ' ')
        .replace(/; \}/g, ' }')
        .replace(/^\{ (.*) \}$/, '$1');
    };

    it.each([
      // any and unknown
      ['v: any', 'v: any'],
      ['v: unknown', 'v: unknown'],
      ['v: Record<string, unknown>', 'v: { [x: string]: unknown }'],
      // functions and promises
      ['v: () => N', 'v: () => 0 | 1 | 2'],
      ['v: (x: S) => void', `v: (x: 'a' | 'b') => void`],
      ['v: Promise<N>', 'v: Promise<0 | 1 | 2>'],
      ['v: Promise<null>', 'v: Promise<null>'],
      // global types
      ['v: Date | null', 'v: Date | null'],
      ['v: Map<N, Obj>', 'v: Map<0 | 1 | 2, { a: string; b: number }>'],
      ['v: Set<NumEnum>', 'v: Set<0 | 1>'],
      ['v: ReadonlyMap<string, N>', 'v: ReadonlyMap<string, 0 | 1 | 2>'],
      ['v: ReadonlySet<N>', 'v: ReadonlySet<0 | 1 | 2>'],
      // enums
      ['v: StrEnum', `v: 'a' | 'b'`],
      ['v: NumEnum', 'v: 0 | 1'],
      ['v: MixedEnum', `v: 0 | 'b'`],
      ['v: NumEnum.A', 'v: 0'],
      ['v: StrEnum | null', `v: 'a' | 'b' | null`],
      ['v: NumEnum[]', 'v: Array<0 | 1>'],
      ['v: Record<NumEnum, string>', 'v: { 0: string; 1: string }'],
      // brands
      ['v: BrandS', `v: string & { __brand: 's' }`],
      ['v: BrandN', `v: number & { __brand: 'n' }`],
      ['v: BrandS | null', `v: (string & { __brand: 's' }) | null`],
      ['v: Record<BrandS, number>', 'v: { [x: string]: number }'],
      ['v: Record<BrandN, string>', 'v: { [x: number]: string }'],
      // symbol brands
      ['v: SymBrandS', 'v: string'],
      ['v: SymBrandN', 'v: number'],
      [`v: string & ZodBrand<'UserId'>`, 'v: string'],
      ['v: SymBrandS[]', 'v: Array<string>'],
      ['v: Record<SymBrandS, number>', 'v: { [x: string]: number }'],
      [
        'v: EntityState<{ id: SymBrandS }, SymBrandS>',
        'v: { ids: Array<string>; entities: { [x: string]: { id: string } } }',
      ],
      // names from namespaces
      ['v: NS.N', 'v: 0 | 1'],
      // modifiers, tuples and nested generics
      ['readonly v: N', 'readonly v: 0 | 1 | 2'],
      ['v: readonly [N, S]', `v: readonly [0 | 1 | 2, 'a' | 'b']`],
      ['v: [a: string, b?: N]', 'v: [a: string, b?: 0 | 1 | 2 | undefined]'],
      [
        'v: EntityState<{ id: number; n: N }, number>',
        'v: { ids: Array<number>; entities: { [x: number]: { id: number; n: 0 | 1 | 2 } } }',
      ],
      // class instances
      ['v: Money', 'v: { amount: number; add: (other: any) => any }'],
      [`v: 'a' | 'b' | (string & {})`, 'v: string & {}'],
    ])('extracts { %s } as { %s }', async (body, expected) => {
      expect(await extract(
        body,
        { strict: true }
      )).toBe(expected);
    });

    it('keeps objects with only optional fields without strict', async () => {
      expect(await extract(
        'v: Partial<Obj>',
        { strict: false }
      )).toBe('v: { a?: string; b?: number }');
    });

    it('reads a version file written from extractType as the same type', async () => {
      const tmpDir = fs.mkdtempSync(`${os.tmpdir()}/remigrate-type-helper-`);
      const version = '20260101_000000';
      const stateFilePath = `${tmpDir}/state.ts`;
      const versionFilePath = `${tmpDir}/${version}.ts`;
      const options = getOptions({ strict: true });

      try {
        fs.writeFileSync(
          stateFilePath,
          `${DECLARATIONS} export type State = { n: N; e: NumEnum };`
        );

        const out = await extractType({
          ...options,
          version,
          stateFilePath,
          stateTypeExpression: 'State'
        });

        expect(out).toBe([
          '{',
          '  n: 0 | 1 | 2;',
          '  e: 0 | 1;',
          `  ${VERSION_FIELD}: '${version}';`,
          '}',
        ].join('\n'));

        fs.writeFileSync(
          versionFilePath,
          `export type ${VERSION_TYPE_PREFIX}${version} = ${out}`
        );

        const prev = await extractTypeFromVersionFile({
          ...options,
          versionFilePath
        });

        expect(
          await areTypesDifferent(out, prev, options)
        ).toBe(false);
      } finally {
        fs.rmSync(tmpDir, { recursive: true });
      }
    });
  });

  describe('extractType()', () => {
    it('calls runTsTypeExtractor with correct parameters', async () => {
      runTsTypeExtractorMock.mockImplementation(vi.fn());

      const version = '20250101_120000';
      const stateTypeExpression = 'MyState';
      const stateFilePath = '/fake/state/file.ts';

      await extractType({
        version,
        stateTypeExpression,
        stateFilePath,
        ts,
        tsCompilerOptions,
        prettierOptions,
      });

      expect(runTsTypeExtractorMock).toHaveBeenCalledWith({
        entryFilePath: stateFilePath,
        ts,
        tsCompilerOptions,
        prettierOptions,
        extractResultType: '__REDUX_REMIGRATE__ExtractResult',
        getEntryFileContents: expect.any(Function),
      });

      expect(
        getTsTypeExtractorCall().getEntryFileContents('type MyState = { name: string };')
      ).toContain(`${stateTypeExpression} & { ${VERSION_FIELD}: '${version}' }`);
    });
  });

  describe('extractTypeFromVersionFile()', () => {
    it('calls runTsTypeExtractor with version from file path', async () => {
      runTsTypeExtractorMock.mockImplementation(vi.fn());

      const version = '20250615_093045';
      const versionFilePath = `/migrations/${version}-init.ts`;

      await extractTypeFromVersionFile({
        versionFilePath,
        ts,
        tsCompilerOptions,
        prettierOptions,
      });

      expect(runTsTypeExtractorMock).toHaveBeenCalledWith({
        entryFilePath: versionFilePath,
        ts,
        tsCompilerOptions,
        prettierOptions,
        extractResultType: '__REDUX_REMIGRATE__ExtractResult',
        getEntryFileContents: expect.any(Function),
      });

      expect(
        getTsTypeExtractorCall().getEntryFileContents('')
      ).toContain(`${VERSION_TYPE_PREFIX}${version}`);
    });
  });

  describe('extractTypeVersion()', () => {
    const versionResult = "'20250101_120000'";
    const run = () => extractTypeVersion({
      filePath: '/fake/state.ts',
      typeExpression: 'MyState',
      ts,
      tsCompilerOptions,
    });

    beforeEach(() => {
      runTsTypeExtractorMock.mockResolvedValue(versionResult);
    });

    it('returns version string when type has version field', async () => {
      runTsTypeExtractorMock.mockResolvedValue(versionResult);
      expect(await run()).toBe(versionResult);

      const call = getTsTypeExtractorCall();
      expect(call.extractResultType).toBe('__REDUX_REMIGRATE__Version');
      expect(call.getEntryFileContents('')).toContain(VERSION_FIELD);
    });

    it('returns false when result is never', async () => {
      runTsTypeExtractorMock.mockResolvedValue('never');
      expect(await run()).toBe(false);
    });
  });

  describe('areTypesDifferent()', () => {
    it('returns true when types are different', async () => {
      expect(await areTypesDifferent(
        '{ foo: string, _remigrateVersion: "1" }',
        '{ foo: number, _remigrateVersion: "2" }',
        { ts, tsCompilerOptions }
      )).toBe(true);
    });

    it('returns false when types are the same', async () => {
      expect(await areTypesDifferent(
        '{ foo: string, _remigrateVersion: "3" }',
        '{ foo: string, _remigrateVersion: "4" }',
        { ts, tsCompilerOptions }
      )).toBe(false);
    });
  });
});
