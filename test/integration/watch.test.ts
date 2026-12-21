import { appendFileSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { build, type Logger } from "vite";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { addBlock, createLibrary, removeLibrary, type BlockFixture } from "../helpers";

type Watcher = { on(event: "event", listener: (e: any) => void): void; off(event: "event", listener: (e: any) => void): void; close(): Promise<void> };

let block: BlockFixture;
let outDir: string;
let watcher: Watcher;
const warnings: string[] = [];
const previousCwd = process.cwd();

const logger: Logger = {
	info() {},
	warn: (message) => void warnings.push(message),
	warnOnce: (message) => void warnings.push(message),
	error: (message) => void warnings.push(message),
	clearScreen() {},
	hasErrorLogged: () => false,
	hasWarned: false,
};

/**
 * Resolves when the watcher finishes its next build
 */
const nextBuild = () =>
	new Promise<void>((resolve, reject) => {
		const timeout = setTimeout(() => {
			watcher.off("event", onEvent);
			reject(new Error("No rebuild within 15 seconds"));
		}, 15_000);
		const onEvent = (event: any) => {
			if (event.code !== "END" && event.code !== "ERROR") return;
			clearTimeout(timeout);
			watcher.off("event", onEvent);
			if (event.code === "ERROR") reject(event.error);
			// Give the watcher a moment to settle before the next change
			else setTimeout(resolve, 100);
		};
		watcher.on("event", onEvent);
	});

/**
 * Makes a change to the block's source and waits for the rebuild it triggers
 */
const change = async (makeChange: () => void) => {
	const rebuilt = nextBuild();
	makeChange();
	await rebuilt;
};

const src = (...path: string[]) => join(block.blockDir, "src", ...path);
const built = (...path: string[]) => readFileSync(join(outDir, ...path), "utf-8");
const builtFiles = () => readdirSync(outDir).sort();

const editBlockJson = (edit: (json: any) => void) => {
	const json = JSON.parse(readFileSync(src("block.json"), "utf-8"));
	edit(json);
	writeFileSync(src("block.json"), JSON.stringify(json, null, "\t"));
};

beforeAll(async () => {
	vi.stubEnv("NODE_ENV", "production");
	// The minimal block's index.jsx doesn't import block.json, like blocks made from the 2.x stubs
	block = addBlock(createLibrary(), "minimal-block");
	outDir = join(block.buildDir, "minimal-block");
	writeFileSync(src("helpers.php"), "<?php // version 1\n");

	process.chdir(block.blockDir);
	vi.resetModules();
	const { createViteBlock } = await import("../../src/index");
	watcher = (await build({
		root: block.blockDir,
		configFile: false,
		logLevel: "warn",
		customLogger: logger,
		// Matches the `vite build --emptyOutDir --watch` dev script in each block's package.json
		build: { emptyOutDir: true, watch: {} },
		plugins: [createViteBlock()],
	})) as unknown as Watcher;
	await nextBuild();
});

afterAll(async () => {
	await watcher?.close();
	process.chdir(previousCwd);
	removeLibrary(block.root);
});

describe("watch mode", () => {
	it("builds the block", () => {
		expect(builtFiles()).toEqual(["block.json", "helpers.php", "index.asset.php", "index.js", "template.php"]);
	});

	it("rebuilds when block.json changes, even though no script imports it", async () => {
		await change(() => editBlockJson((json) => (json.title = "Renamed Block")));

		expect(JSON.parse(built("block.json")).title).toBe("Renamed Block");
	});

	it("rebuilds when a PHP file other than template.php or render.php changes", async () => {
		await change(() => writeFileSync(src("helpers.php"), "<?php // version 2\n"));

		expect(built("helpers.php")).toBe("<?php // version 2\n");
	});

	it("builds a view script added to block.json", async () => {
		writeFileSync(src("view.js"), "console.log('added view script');\n");

		await change(() => editBlockJson((json) => (json.viewScript = "file:./view.js")));

		expect(builtFiles()).toEqual(expect.arrayContaining(["view.js", "view.asset.php"]));
		expect(built("view.js")).toContain("added view script");
	});

	it("emits a stylesheet newly declared in block.json instead of bundling it", async () => {
		writeFileSync(src("extra.css"), ".extra {\n\tcolor: blue;\n}\n");
		await change(() => editBlockJson((json) => (json.style = "file:./extra.css")));

		await change(() => appendFileSync(src("index.jsx"), '\nimport "./extra.css";\n'));

		expect(built("extra.css")).toContain(".extra");
		expect(builtFiles()).not.toContain("index.css");
		expect(warnings.filter((warning) => warning.includes("not declared"))).toEqual([]);
	});

	it("keeps every file it has built so far", () => {
		expect(builtFiles()).toEqual([
			"block.json",
			"extra.css",
			"helpers.php",
			"index.asset.php",
			"index.js",
			"template.php",
			"view.asset.php",
			"view.js",
		]);
	});
});
