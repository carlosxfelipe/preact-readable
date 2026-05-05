#!/usr/bin/env -S deno run --allow-read --allow-write
/**
 * Applies the "readable" patch to Preact:
 * 1. Adds "readable" scripts to package.json.
 * 2. Configures babel.config.js to skip property mangling when PREACT_READABLE=true.
 * Idempotent: can be run multiple times.
 */

import { dirname, fromFileUrl, join } from "jsr:@std/path@^1.0.0";

const ROOT = join(dirname(fromFileUrl(import.meta.url)), "..");
const PKG_PATH = join(ROOT, "package.json");
const BABEL_PATH = join(ROOT, "babel.config.js");

const READABLE_SCRIPTS: Record<string, string> = {
	readable: "npm-run-all --parallel 'readable:*'",
	"readable:core":
		"cross-env PREACT_READABLE=true microbundle build --raw --no-generateTypes --no-compress -f esm -o dist-readable",
	"readable:hooks":
		"cross-env PREACT_READABLE=true microbundle build --raw --no-generateTypes --no-compress -f esm -o ../hooks/dist-readable --cwd hooks",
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

	// Insert scripts after "postbuild" or at the end if not found.
	const anchor = "postbuild";
	const hasAnchor = entries.some(([k]) => k === anchor);

	for (const [k, v] of entries) {
		result.push([k, v]);
		if (hasAnchor && k === anchor) {
			for (const [rk, rv] of Object.entries(READABLE_SCRIPTS)) {
				if (!pkg.scripts[rk]) {
					result.push([rk, rv]);
					changed = true;
				}
			}
		}
	}
	if (!hasAnchor) {
		for (const [rk, rv] of Object.entries(READABLE_SCRIPTS)) {
			if (!pkg.scripts[rk]) {
				result.push([rk, rv]);
				changed = true;
			}
		}
	}

	if (!changed) return false;

	pkg.scripts = Object.fromEntries(result);
	const out = JSON.stringify(pkg, null, indent).replaceAll("\n", eol) + eol;
	await Deno.writeTextFile(PKG_PATH, out);
	return true;
}

async function patchBabelConfig(): Promise<boolean> {
	const src = await Deno.readTextFile(BABEL_PATH);

	if (src.includes("PREACT_READABLE")) {
		return false; // already applied
	}

	let out = src;

	// 1. Declare "readable" constant after "noModules".
	const noModulesRe =
		/(\n[ \t]*const noModules = String\(process\.env\.BABEL_NO_MODULES\) === ['"]true['"];)/;
	const noModulesMatch = out.match(noModulesRe);
	if (!noModulesMatch) {
		throw new Error(
			"Could not find 'const noModules' in babel.config.js.",
		);
	}
	const quote = noModulesMatch[1].includes('"') ? '"' : "'";
	const indentMatch = noModulesMatch[1].match(/\n([ \t]*)const/);
	const indent = indentMatch ? indentMatch[1] : "\t";
	const readableDecl = `\n${indent}const readable = String(process.env.PREACT_READABLE) === ${quote}true${quote};`;
	out = out.replace(noModulesRe, (_m, p1) => `${p1}${readableDecl}`);

	// 2. Wrap property mangling block in "if (!readable)".
	const blockRe =
		/\n([ \t]*)const rename = \{\};\n([\s\S]*?const mangle = require\(['"]\.\/mangle\.json['"]\);[\s\S]*?\n\1\})\n/;
	const m = blockRe.exec(out);
	if (!m) {
		throw new Error(
			"Could not find mangle block in babel.config.js.",
		);
	}
	const baseIndent = m[1];
	const unit = baseIndent.startsWith("\t") ? "\t" : "  ";
	const indented = m[2]
		.split("\n")
		.map((line) => (line.length ? unit + line : line))
		.join("\n");
	const replacement = `\n${baseIndent}const rename = {};\n${baseIndent}if (!readable) {\n${indented}\n${baseIndent}}\n`;
	const start = m.index;
	out = out.slice(0, start) + replacement + out.slice(start + m[0].length);

	await Deno.writeTextFile(BABEL_PATH, out);
	return true;
}

async function main() {
	const pkgChanged = await patchPackageJson();
	console.log(
		pkgChanged
			? "✓ package.json updated with 'readable' scripts."
			: "• package.json already contains 'readable' scripts.",
	);

	const babelChanged = await patchBabelConfig();
	console.log(
		babelChanged
			? "✓ babel.config.js updated with PREACT_READABLE support."
			: "• babel.config.js already supports PREACT_READABLE.",
	);
}

if (import.meta.main) {
	await main();
}
