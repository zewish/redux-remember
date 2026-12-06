import { type Options } from '@babel/preset-env';
import { type InputOptions, type PresetItem } from '@babel/core';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.filename);

const browsers = [
  '>1%',
  'last 4 versions',
  'Firefox ESR'
];

const getPresets = ({
  modules,
  targets = { browsers }
}: Partial<Options> = {}): PresetItem[] => [
  require.resolve('@babel/preset-typescript'),
  [require.resolve('@babel/preset-env'), {
    modules,
    targets,
    exclude: ['@babel/plugin-transform-regenerator', 'transform-typeof-symbol']
  }]
];

const config: InputOptions = {
  assumptions: {
    constantReexports: true,
    enumerableModuleMeta: true,
    ignoreFunctionLength: true,
    ignoreToPrimitiveHint: true,
    mutableTemplateObject: true,
    noClassCalls: true,
    noClassPrototypeAssign: true,
    noConstructorPrimitiveReturn: true,
    noDocumentAll: true,
    objectRestNoSymbols: true,
    privateFieldsAsProperties: true,
    pureGetters: true,
    setClassMethods: true,
    setComputedProperties: true,
    setPublicClassFields: true,
    skipForOfIteratorClosing: true,
    superIsCallableConstructor: true,
  },
  plugins: [
    [require.resolve('@babel/plugin-transform-object-rest-spread'), {
      useBuiltIns: true
    }]
  ],
  presets: getPresets(),
  env: {
    cjs: {
      presets: getPresets({ modules: 'commonjs' }),
      plugins: [
        [require.resolve('babel-plugin-replace-import-extension'), {
          "extMapping": { ".ts": ".cjs" }
        }]
      ]
    },
    mjs: {
      presets: getPresets({ modules: false }),
      plugins: [
        [require.resolve('babel-plugin-replace-import-extension'), {
          "extMapping": { ".ts": ".mjs" }
        }]
      ]
    },
    test: {
      presets: getPresets({
        targets: { node: 'current' }
      })
    }
  }
};

export default config;
