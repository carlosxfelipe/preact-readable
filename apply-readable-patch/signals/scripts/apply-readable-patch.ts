#!/usr/bin/env -S deno run --allow-read --allow-write
/**
 * Applies the "readable" patch to Signals:
 * Adds "readable" scripts to package.json.
 * Babel adjustment is unnecessary here as mangling is handled by Terser
 * and disabled via the --no-compress flag.
 * Idempotent: can be run multiple times.
 */

import { dirname, fromFileUrl, join } from "jsr:@std/path@^1.0.0";

const ROOT = join(dirname(fromFileUrl(import.meta.url)), "..");
const PKG_PATH = join(ROOT, "package.json");

const GLOBALS =
	"@preact/signals-core=preactSignalsCore,preact/hooks=preactHooks,@preact/signals-react/runtime=reactSignalsRuntime";

const READABLE_SCRIPTS: Record<string, string> = {
	readable: "run-p readable:*",
	_readable: `microbundle --raw --no-generateTypes --no-compress -f esm --globals ${GLOBALS}`,
	"readable:core":
		"pnpm _readable --cwd packages/core -o ../../dist-readable/signals-core.js",
	"readable:preact":
		"pnpm _readable --cwd packages/preact -o ../../dist-readable/signals-preact.js",
	"readable:preact-utils":
		"pnpm _readable --cwd packages/preact/utils -o ../../../dist-readable/signals-preact-utils.js",
	"readable:react":
		'pnpm _readable --cwd packages/react -o ../../dist-readable/signals-react.js --external "react,@preact/signals-react/runtime,@preact/signals-core"',
	"readable:react-utils":
		"pnpm _readable --cwd packages/react/utils -o ../../../dist-readable/signals-react-utils.js",
	"readable:react-runtime":
		"pnpm _readable --cwd packages/react/runtime -o ../../../dist-readable/signals-react-runtime.js",
};

/** Detects file indentation. */
function detectIndent(src: string): string {
	const m = src.match(/^([ \t]+)"/m);
	if (!m) return "  ";
	return m[1];
}

/** Detects file EOL. */
function detectEol(src: string): string {
	return src.includes("\r\n") ? "\r\n" : "\n";
}

async function patchPackageJson(): Promise<boolean> {
	const original = await Deno.readTextFile(PKG_PATH);
	const indent = detectIndent(original);
	const eol = detectEol(original);
	const pkg = JSON.parse(original);

	if (!pkg.scripts || typeof pkg.scripts !== "object") {
		throw new Error("package.json is missing a 'scripts' object.");
	}

	let changed = false;
	const entries = Object.entries(pkg.scripts) as [string, string][];
	const result: [string, string][] = [];

	// Skip if all scripts already exist and match
	const hasAll = Object.entries(READABLE_SCRIPTS).every(
		([k, v]) => pkg.scripts[k] === v,
	);
	if (hasAll) return false;

	// Remove old scripts for clean re-insertion
	const readableKeys = Object.keys(READABLE_SCRIPTS);
	const filteredEntries = entries.filter(([k]) => !readableKeys.includes(k));

	// Insert scripts after the last "postbuild:*" anchor
	const anchor = [...filteredEntries]
		.reverse()
		.find(([k]) => k.startsWith("postbuild:"))?.[0];

	for (const [k, v] of filteredEntries) {
		result.push([k, v]);
		if (k === anchor) {
			for (const [rk, rv] of Object.entries(READABLE_SCRIPTS)) {
				result.push([rk, rv]);
				changed = true;
			}
		}
	}

	if (!anchor) {
		for (const [rk, rv] of Object.entries(READABLE_SCRIPTS)) {
			result.push([rk, rv]);
			changed = true;
		}
	}

	pkg.scripts = Object.fromEntries(result);
	const out = JSON.stringify(pkg, null, indent).replaceAll("\n", eol) + eol;
	await Deno.writeTextFile(PKG_PATH, out);
	return true;
}

async function main() {
	const pkgChanged = await patchPackageJson();
	console.log(
		pkgChanged
			? "✓ package.json updated with 'readable' scripts."
			: "• package.json already contains 'readable' scripts.",
	);
}

if (import.meta.main) {
	await main();
}
