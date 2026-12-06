// Jest transform: @swc/jest plus one targeted patch for ESM-only dependencies.
//
// React Router 8 contains a single `import.meta.hot` check (Vite hot-reload, used only in its
// framework/SSR mode). `import.meta` cannot exist in CommonJS, so the file can't be compiled
// for Jest. Outside Vite's dev server `import.meta.hot` is always undefined, so replacing that
// exact expression with `undefined` in node_modules preserves behaviour.
const { createTransformer: createSwcTransformer } = require('@swc/jest');

const patch = (source, filename) =>
  filename.includes('node_modules') ? source.replaceAll('import.meta.hot', 'undefined') : source;

module.exports = {
  createTransformer(options) {
    const swc = createSwcTransformer(options);
    return {
      ...swc,
      process: (source, filename, jestOptions) =>
        swc.process(patch(source, filename), filename, jestOptions),
      processAsync: (source, filename, jestOptions) =>
        swc.processAsync(patch(source, filename), filename, jestOptions),
      getCacheKey: (source, filename, jestOptions) =>
        swc.getCacheKey(patch(source, filename), filename, jestOptions),
    };
  },
};
