# Patch Scripts for Readable Versions

This directory contains the scripts and patches used to generate readable distribution files from the original source code.

The structure is divided into two folders, corresponding to the following official repositories:

1.  **[preact](https://github.com/preactjs/preact)**: Scripts applied to the Preact core and hooks.
2.  **[signals](https://github.com/preactjs/signals)**: Scripts applied to the Signals library (core and integrations).

## How to Use

To apply these patches to the official repositories, follow these steps:

1.  **Clone the target repository** (Preact or Signals).
2.  **Copy the corresponding script** from this folder into the `scripts/` directory of the cloned project.
3.  **Run the script** using Deno from the project root:

```bash
deno run --allow-read --allow-write scripts/apply-readable-patch.ts
```

## Why these patches?

These patches are essential to ensure that the CDN distributions remain understandable for debugging and learning purposes, while maintaining fidelity to the original code. They typically add specific build scripts to `package.json` that disable minification/mangling for the "readable" versions.
