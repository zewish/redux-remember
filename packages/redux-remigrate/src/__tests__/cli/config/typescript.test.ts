import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import ts from 'typescript';
import { RemigrateCliError, log } from '../../../cli/utils/common.ts';
import { loadTs, loadTsCompilerOpts, getTsImportExtension } from '../../../cli/config/typescript.ts';
import type { TsApi } from '../../../cli/config/types.ts';

vi.mock('typescript', async (importOriginal) => ({
  default: {
    ...await importOriginal<typeof import('typescript')>(),
    findConfigFile: vi.fn(),
    readConfigFile: vi.fn(),
    parseJsonConfigFileContent: vi.fn(),
  }
}));

vi.mock('../../../cli/utils/typescript.ts', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../../cli/utils/typescript.ts')>(),
  formatTsDiagnostics: vi.fn(() => 'formatted error'),
}));

describe('cli/config/typescript.ts', () => {
  const tsconfigPath = '/path/to/tsconfig.json';
  const mockCompilerOptions: ts.CompilerOptions = {
    strict: true,
    module: ts.ModuleKind.ESNext,
  };

  beforeEach(() => {
    vi.mocked(ts.findConfigFile).mockReturnValue(tsconfigPath);
    vi.mocked(ts.readConfigFile).mockReturnValue({
      config: {
        compilerOptions: mockCompilerOptions
      },
    });
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  describe('loadTs()', () => {
    const fakeTs = (version: string) => ({ version }) as TsApi;
    const importFrom = (modules: Record<string, TsApi>) => (id: string) => (
      id in modules
        ? Promise.resolve({ default: modules[id] })
        : Promise.reject(new Error(`Cannot find module '${id}'`))
    );

    const logInfo = vi.spyOn(log, 'info').mockImplementation(() => {});

    it('loads the installed typescript by default', async () => {
      expect(await loadTs()).toBe(ts);
    });

    it.each(['5.9.3', '6.0.3'])('uses TypeScript %s as is', async (version) => {
      const installed = fakeTs(version);

      expect(await loadTs(importFrom({ typescript: installed }))).toBe(installed);
      expect(logInfo).not.toHaveBeenCalled();
    });

    it('uses @typescript/typescript6 for TypeScript 7', async () => {
      const compat = fakeTs('6.0.3');

      expect(await loadTs(importFrom({
        'typescript': fakeTs('7.0.2'),
        '@typescript/typescript6': compat,
      }))).toBe(compat);
    });

    it('throws with the install command for TypeScript 7 without @typescript/typescript6', async () => {
      await expect(loadTs(importFrom({ typescript: fakeTs('7.0.2') }))).rejects.toThrow(
        new RemigrateCliError(
          'TypeScript 7.0.2 is not supported yet. Install the TypeScript 6 compatibility package, '
          + 'remigrate then uses it automatically:\n  npm i -D @typescript/typescript6'
        )
      );
    });
  });

  describe('loadTsCompilerOpts()', () => {
    it('throws an error when no tsconfig is found', () => {
      vi.mocked(ts.findConfigFile).mockReturnValue(undefined);

      expect(() => loadTsCompilerOpts(ts, tsconfigPath)).toThrow(
        new RemigrateCliError('No tsconfig.json found - check the "tsconfigPath" option')
      );
    });

    it('throws an error when tsconfig has read errors', () => {
      vi.mocked(ts.readConfigFile).mockReturnValue({
        error: {} as ts.Diagnostic,
      });

      expect(() => loadTsCompilerOpts(ts, tsconfigPath)).toThrow(
        new RemigrateCliError('Failed to read tsconfig:\nformatted error')
      );
    });

    it('throws an error when tsconfig has parse errors', () => {
      vi.mocked(ts.parseJsonConfigFileContent).mockReturnValue({
        options: {},
        fileNames: [],
        errors: [{} as ts.Diagnostic],
      });

      expect(() => loadTsCompilerOpts(ts, tsconfigPath)).toThrow(
        new RemigrateCliError('Failed to parse tsconfig:\nformatted error')
      );
    });

    it('returns compiler options on success', () => {
      vi.mocked(ts.parseJsonConfigFileContent).mockReturnValue({
        options: mockCompilerOptions,
        fileNames: [],
        errors: [],
      });

      expect(loadTsCompilerOpts(ts, tsconfigPath)).toEqual(mockCompilerOptions);
    });
  });

  describe('getTsImportExtension()', () => {
    it('returns .ts for Node16+ resolution with allowImportingTsExtensions', () => {
      expect(getTsImportExtension(ts, {
        moduleResolution: ts.ModuleResolutionKind.Node16,
        allowImportingTsExtensions: true,
      })).toBe('.ts');
    });

    it('returns .js for Node16+ resolution without allowImportingTsExtensions', () => {
      expect(getTsImportExtension(ts, {
        moduleResolution: ts.ModuleResolutionKind.Node16,
        allowImportingTsExtensions: false,
      })).toBe('.js');
    });

    it('returns .js for NodeNext resolution without allowImportingTsExtensions', () => {
      expect(getTsImportExtension(ts, {
        moduleResolution: ts.ModuleResolutionKind.NodeNext,
        allowImportingTsExtensions: false,
      })).toBe('.js');
    });

    it('returns .js for ES2015+ module', () => {
      expect(getTsImportExtension(ts, {
        moduleResolution: ts.ModuleResolutionKind.Classic,
        module: ts.ModuleKind.ES2015,
      })).toBe('.js');
    });

    it('returns .js for ESNext module', () => {
      expect(getTsImportExtension(ts, {
        moduleResolution: ts.ModuleResolutionKind.Classic,
        module: ts.ModuleKind.ESNext,
      })).toBe('.js');
    });

    it('returns empty string for CommonJS module', () => {
      expect(getTsImportExtension(ts, {
        moduleResolution: ts.ModuleResolutionKind.Classic,
        module: ts.ModuleKind.CommonJS,
      })).toBe('');
    });
  });
});
