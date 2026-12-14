// Adds DOM matchers such as toBeInTheDocument() to Jest's expect.
import '@testing-library/jest-dom/jest-globals';
import { TextDecoder, TextEncoder } from 'node:util';

// React Router uses TextEncoder, which jsdom doesn't provide.
Object.assign(globalThis, { TextEncoder, TextDecoder });

// Browsers give every File a webkitRelativePath ("" unless picked as part of a folder);
// jsdom doesn't implement it, so supply the browser default.
if (!('webkitRelativePath' in File.prototype)) {
  Object.defineProperty(File.prototype, 'webkitRelativePath', {
    configurable: true,
    get: () => '',
  });
}
