// Adds DOM matchers such as toBeInTheDocument() to Jest's expect.
import '@testing-library/jest-dom/jest-globals';
import { TextDecoder, TextEncoder } from 'node:util';

// React Router uses TextEncoder, which jsdom doesn't provide.
Object.assign(globalThis, { TextEncoder, TextDecoder });
