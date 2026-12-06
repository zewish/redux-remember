import type { RemigrateOptions } from '../config/index.ts';
import { runTsTypeExtractor } from './typescript.ts';
import { getVersionFromFileName, VERSION_FIELD, VERSION_TYPE_PREFIX } from './version.ts';

type ExtractOptions = { version: string } & Pick<
  RemigrateOptions,
  'ts' | 'tsCompilerOptions' | 'stateFilePath' | 'stateTypeExpression' | 'prettierOptions'
>;

type ExtractFileOptions = { versionFilePath: string } & Pick<
  RemigrateOptions,
  'ts' | 'tsCompilerOptions' | 'prettierOptions'
>;

export const EXTRACT_TYPE_UTILS = `
  type __REDUX_REMIGRATE__Extract<T> =
    // any
    0 extends 1 & T ? T
    // unknown
    : (<G>() => G extends T ? 1 : 2) extends (<G>() => G extends unknown ? 1 : 2) ? T
    : T extends (...args: infer A) => infer R
      ? (...args: __REDUX_REMIGRATE__Extract<A>) => __REDUX_REMIGRATE__Unalias<__REDUX_REMIGRATE__Extract<R>>
    : T extends Promise<infer U>
      ? Promise<[U & {}] extends [never] ? U : __REDUX_REMIGRATE__Extract<U & {}>>
    // Global types
    : T extends Date ? Date
    : T extends Map<infer K, infer V>
      ? Map<__REDUX_REMIGRATE__Unalias<__REDUX_REMIGRATE__Extract<K>>, __REDUX_REMIGRATE__Unalias<__REDUX_REMIGRATE__Extract<V>>>
    : T extends Set<infer V>
      ? Set<__REDUX_REMIGRATE__Unalias<__REDUX_REMIGRATE__Extract<V>>>
    : T extends ReadonlyMap<infer K, infer V>
      ? ReadonlyMap<__REDUX_REMIGRATE__Unalias<__REDUX_REMIGRATE__Extract<K>>, __REDUX_REMIGRATE__Unalias<__REDUX_REMIGRATE__Extract<V>>>
    : T extends ReadonlySet<infer V>
      ? ReadonlySet<__REDUX_REMIGRATE__Unalias<__REDUX_REMIGRATE__Extract<V>>>
    : [__REDUX_REMIGRATE__BrandKeys<T>] extends [never]
      // Branded keys
      ? true extends __REDUX_REMIGRATE__IsBrand<keyof T>
        ? __REDUX_REMIGRATE__Extract<{ [K in keyof T as __REDUX_REMIGRATE__UnbrandKey<K>]: T[K] }>
        : {
          [K in keyof T]: T[K] extends string
            ? true extends __REDUX_REMIGRATE__IsBrand<T[K]>
              ? __REDUX_REMIGRATE__Unalias<T[K]>
              : __REDUX_REMIGRATE__ExtractUnion<T[K]>
            : __REDUX_REMIGRATE__Unalias<__REDUX_REMIGRATE__Extract<T[K]>>;
        } & {}
      // Branded string or number
      : __REDUX_REMIGRATE__Literal<T>;

  type __REDUX_REMIGRATE__ExtractUnion<T extends string> = \`\${T}_\` extends \`\${infer U}_\`
    ? U
    : never;

  type __REDUX_REMIGRATE__Unalias<T> = 0 extends 1 & T
    ? T
    : (T extends unknown ? [__REDUX_REMIGRATE__Literal<T>] : never)[0];

  type __REDUX_REMIGRATE__Literal<T> = [__REDUX_REMIGRATE__BrandKeys<T>] extends [never]
    ? T extends number
      ? \`\${T}\` extends \`\${infer U extends number}\` ? U : T
      : T extends string ? __REDUX_REMIGRATE__ExtractUnion<T> : T
    : [__REDUX_REMIGRATE__BrandKeys<T> & symbol] extends [never]
      ? T & {}
      : T extends string ? string : number;

  type __REDUX_REMIGRATE__BrandKeys<T> = T extends string
    ? __REDUX_REMIGRATE__ExtraKeys<keyof T, string>
    : T extends number
      ? __REDUX_REMIGRATE__ExtraKeys<keyof T, number>
      : never;

  type __REDUX_REMIGRATE__ExtraKeys<K, P> = K extends keyof P ? never : K;

  type __REDUX_REMIGRATE__IsBrand<T> = T extends unknown
    ? [__REDUX_REMIGRATE__BrandKeys<T>] extends [never] ? false : true
    : never;

  type __REDUX_REMIGRATE__UnbrandKey<K> = [__REDUX_REMIGRATE__BrandKeys<K>] extends [never]
    ? K
    : K extends string ? string : number;
`;

export const getTypeExtractorCode = (typeExpression: string): {
  extractResultType: string;
  getEntryFileContents: (contents: string) => string;
} => ({
  extractResultType: '__REDUX_REMIGRATE__ExtractResult',
  getEntryFileContents: (contents) => `
    ${contents}
    ${EXTRACT_TYPE_UTILS}
    type __REDUX_REMIGRATE__ExtractResult = __REDUX_REMIGRATE__Extract<${typeExpression}>;
  `
});

export const extractType = ({
  version,
  stateTypeExpression,
  stateFilePath,
  ...opts
}: ExtractOptions): Promise<string> => runTsTypeExtractor({
  ...opts,
  entryFilePath: stateFilePath,
  ...getTypeExtractorCode(
    `${stateTypeExpression} & { ${VERSION_FIELD}: '${version}' }`
  ),
});

export const extractTypeFromVersionFile = async ({
  versionFilePath,
  ...opts
}: ExtractFileOptions): Promise<string> => runTsTypeExtractor({
  ...opts,
  entryFilePath: versionFilePath,
  ...getTypeExtractorCode(
    `${VERSION_TYPE_PREFIX}${getVersionFromFileName(versionFilePath)}`
  ),
});

export const extractTypeVersion = async ({ filePath, typeExpression, ts, tsCompilerOptions }: {
  filePath: string,
  typeExpression: string,
} & Pick<RemigrateOptions, 'ts' | 'tsCompilerOptions'>): Promise<string | false> => {
  const result = await runTsTypeExtractor({
    ts,
    tsCompilerOptions,
    prettierOptions: undefined,
    entryFilePath: filePath,
    extractResultType: '__REDUX_REMIGRATE__Version',
    getEntryFileContents: (contents) => `
      ${contents}
      ${EXTRACT_TYPE_UTILS}
      type __REDUX_REMIGRATE__Version = __REDUX_REMIGRATE__Extract<${typeExpression}> extends {
        ${VERSION_FIELD}: infer V
      }
        ? V
        : never;
    `
  });

  if (result === 'never') {
    return false;
  }

  return result;
};

export const areTypesDifferent = async (
  type1: string,
  type2: string,
  { ts, tsCompilerOptions }: Pick<RemigrateOptions, 'ts' | 'tsCompilerOptions'>
): Promise<boolean> => {
  const extractResultType = `__REDUX_REMIGRATE__CompareResult`;
  const code = await runTsTypeExtractor({
    entryFilePath: '__REMIGRATE_COMPARE__.ts',
    extractResultType,
    getEntryFileContents: () => `
      type DiffTypes<T, U> = (<G>() => G extends T ? 1 : 2) extends (<G>() => G extends U ? 1 : 2)
        ? false
        : true;

      type Type1 = ${type1};
      type Type2 = ${type2};

      type ${extractResultType} = DiffTypes<
        Omit<Type1, '${VERSION_FIELD}'>,
        Omit<Type2, '${VERSION_FIELD}'>
      >;
    `,
    ts,
    tsCompilerOptions,
    prettierOptions: undefined,
  });

  return code === 'true';
};
