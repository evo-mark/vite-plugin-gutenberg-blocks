import { spawnSync } from "node:child_process";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { toPhpValue, writeBlocksManifest } from "../../src/manifest";
import { createLibrary, createPluginContext, removeLibrary } from "../helpers";

const hasPhp = spawnSync("php", ["-v"]).status === 0;

/**
 * Loads a PHP file and returns what it evaluates to, decoded from JSON
 */
const evaluatePhp = (file: string) => {
	const result = spawnSync("php", ["-r", `echo json_encode(require $argv[1]);`, file], { encoding: "utf-8" });
	expect(result.stderr).toBe("");
	return JSON.parse(result.stdout);
};

describe("toPhpValue", () => {
	it.each([
		[null, "null"],
		[undefined, "null"],
		[true, "true"],
		[false, "false"],
		[42, "42"],
		[1.5, "1.5"],
		[-3, "-3"],
		[Infinity, "null"],
		[NaN, "null"],
	])("converts %s to %s", (value, php) => {
		expect(toPhpValue(value)).toBe(php);
	});

	it("single-quotes strings, so PHP never interpolates them", () => {
		expect(toPhpValue("$schema")).toBe("'$schema'");
	});

	it("escapes quotes and backslashes in strings", () => {
		expect(toPhpValue("it's C:\\path")).toBe("'it\\'s C:\\\\path'");
	});

	it("writes empty arrays and objects as []", () => {
		expect(toPhpValue([])).toBe("[]");
		expect(toPhpValue({})).toBe("[]");
	});

	it("writes nested arrays and objects with tab indentation", () => {
		expect(toPhpValue({ supports: { html: false }, keywords: ["one", 2] })).toBe(
			[
				"[",
				"\t'supports' => [",
				"\t\t'html' => false,",
				"\t],",
				"\t'keywords' => [",
				"\t\t'one',",
				"\t\t2,",
				"\t],",
				"]",
			].join("\n"),
		);
	});

	it.skipIf(!hasPhp)("produces PHP that evaluates to the original value", () => {
		const root = createLibrary();
		try {
			const value = {
				$schema: "https://schemas.wp.org/trunk/block.json",
				quote: "it's \"quoted\" with a \\ backslash and {$braces}",
				nested: { list: [1, 2.5, true, null, { deep: "value" }], empty: [] },
			};
			const file = join(root, "value.php");
			writeFileSync(file, `<?php return ${toPhpValue(value)};`);

			expect(evaluatePhp(file)).toEqual(value);
		} finally {
			removeLibrary(root);
		}
	});
});

describe("writeBlocksManifest", () => {
	let buildDir: string;

	beforeEach(() => {
		buildDir = join(createLibrary(), "build");
		mkdirSync(buildDir);
	});

	afterEach(() => {
		removeLibrary(join(buildDir, ".."));
	});

	const addBuiltBlock = (name: string, blockJson: string | null) => {
		mkdirSync(join(buildDir, name));
		if (blockJson !== null) writeFileSync(join(buildDir, name, "block.json"), blockJson);
	};

	it("does nothing when the build folder doesn't exist", () => {
		const { context } = createPluginContext();
		const missing = join(buildDir, "missing");

		writeBlocksManifest.call(context, missing);

		expect(readdirSync(buildDir)).toEqual([]);
	});

	it("collects every built block.json, keyed by folder name", () => {
		const { context, warnings } = createPluginContext();
		addBuiltBlock("first", JSON.stringify({ name: "test/first", apiVersion: 3 }));
		addBuiltBlock("second", JSON.stringify({ name: "test/second" }));

		writeBlocksManifest.call(context, buildDir);

		const manifest = readFileSync(join(buildDir, "blocks-manifest.php"), "utf-8");
		expect(manifest).toBe(
			[
				"<?php",
				"// This file is generated. Do not modify it manually.",
				"return [",
				"\t'first' => [",
				"\t\t'name' => 'test/first',",
				"\t\t'apiVersion' => 3,",
				"\t],",
				"\t'second' => [",
				"\t\t'name' => 'test/second',",
				"\t],",
				"];",
				"",
			].join("\n"),
		);
		expect(warnings).toEqual([]);
	});

	it("skips files and folders without a block.json", () => {
		const { context } = createPluginContext();
		addBuiltBlock("block", JSON.stringify({ name: "test/block" }));
		addBuiltBlock("not-a-block", null);
		writeFileSync(join(buildDir, "stray.json"), "{}");

		writeBlocksManifest.call(context, buildDir);

		const manifest = readFileSync(join(buildDir, "blocks-manifest.php"), "utf-8");
		expect(manifest).toContain("'block' =>");
		expect(manifest).not.toContain("not-a-block");
		expect(manifest).not.toContain("stray");
	});

	it("warns about and skips a block.json that isn't valid JSON", () => {
		const { context, warnings } = createPluginContext();
		addBuiltBlock("good", JSON.stringify({ name: "test/good" }));
		addBuiltBlock("broken", "{ not json");

		writeBlocksManifest.call(context, buildDir);

		expect(warnings).toHaveLength(1);
		expect(warnings[0]).toMatch(/^Skipping broken in blocks-manifest\.php: /);
		const manifest = readFileSync(join(buildDir, "blocks-manifest.php"), "utf-8");
		expect(manifest).toContain("'good' =>");
		expect(manifest).not.toContain("'broken'");
	});

	it("writes an empty manifest when there are no blocks", () => {
		const { context } = createPluginContext();

		writeBlocksManifest.call(context, buildDir);

		expect(readFileSync(join(buildDir, "blocks-manifest.php"), "utf-8")).toContain("return [];");
	});

	it("leaves no temporary file behind", () => {
		const { context } = createPluginContext();
		addBuiltBlock("block", JSON.stringify({ name: "test/block" }));

		writeBlocksManifest.call(context, buildDir);

		expect(readdirSync(buildDir).sort()).toEqual(["block", "blocks-manifest.php"]);
	});

	it.skipIf(!hasPhp)("writes a manifest PHP loads as the decoded block.json files", () => {
		const { context } = createPluginContext();
		const blockJson = {
			$schema: "https://schemas.wp.org/trunk/block.json",
			apiVersion: 3,
			name: "test/block",
			title: "Rob's \"Block\"",
			supports: { html: false, color: { background: true } },
			editorScript: "file:./index.js",
			style: ["file:./style.css"],
		};
		addBuiltBlock("block", JSON.stringify(blockJson));

		writeBlocksManifest.call(context, buildDir);

		expect(evaluatePhp(join(buildDir, "blocks-manifest.php"))).toEqual({ block: blockJson });
	});
});
