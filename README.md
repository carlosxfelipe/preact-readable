# Preact Readable CDN Dist

This project provides a distribution of Preact and Signals using readable internal property names instead of mangled ones.

## Key Features
- Preact Core and Hooks with human-readable internal state.
- Preact Signals integrated with readable property mapping.
- Zero-build setup using browser-native importmap.
- Persistence example using useSignal and effect.

## Project Structure
- preact.mjs: The core Preact library.
- preact-hooks.mjs: Standard hooks implementation.
- signals-preact.module.js: Reactive signals tailored for this readable distribution.
- index.html: Demo application showing the importmap configuration.
- [apply-readable-patch](./apply-readable-patch): Scripts used to generate these readable builds from official sources.

## Usage
To test the project, run the following command in the root directory:
```bash
npx serve
```
Then open http://localhost:3000 in your browser. The importmap handles all dependency resolution locally.

## Generation

The distribution files in this repository were generated using custom patch scripts found in the [apply-readable-patch](./apply-readable-patch) directory. These scripts were applied to the official Preact and Signals repositories to produce builds that maintain readable internal property names, facilitating debugging and learning.

## Technical Note
Resolved property mismatch in `signals-preact.module.js` where Signals expected mangled names (__v, __) while the core used readable names (._vnode, ._parent). Mapping was synchronized for compatibility.
