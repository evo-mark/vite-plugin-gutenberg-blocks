import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { resolveConfig, type ResolvedConfig } from "vite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { transform } from "../../src/transform";
import { createLibrary, createPluginContext, inDirectory, removeLibrary } from "../helpers";

let root: string;
let blockDir: string;
let config: ResolvedConfig;

const sources: Record<string, string> = {
	"style.css": ".block {\n\tcolor: red;\n}\n",
	"editor-style.scss": "$accent: #abcdef;\n.editor {\n\tcolor: $accent;\n\t.inner { margin: 0; }\n}\n",
	"frontend/view.css": ".view {\n\tdisplay: grid;\n}\n",
	"extra.css": ".extra {\n\tcolor: blue;\n}\n",
};

beforeAll(async () => {
	root = createLibrary();
	blockDir = join(root, "development", "packages", "my-block");
	for (const [file, contents] of Object.entries(sources)) {
		mkdirSync(dirname(join(blockDir, "src", file)), { recursive: true });
		writeFileSync(join(blockDir, "src", file), contents);
	}
	config = await resolveConfig({ root: blockDir, configFile: false, logLevel: "silent" }, "build");
});

afterAll(() => removeLibrary(root));

/**
 * Runs the transform hook from the block folder, as Vite would
 */
const run = (file: string, blockJson: any, query = "") => {
	const plugin = createPluginContext();
	const id = join(blockDir, "src", file) + query;
	const result = inDirectory(blockDir, () => transform.call(plugin.context, sources[file] ?? "", id, blockJson, config));
	return { ...plugin, result };
};

describe("transform", () => {
	it("ignores files that aren't stylesheets", async () => {
		const { result, emitted, warnings } = run("index.jsx", { style: "file:./style.css" });

		expect(await result).toBeUndefined();
		expect(emitted).toEqual([]);
		expect(warnings).toEqual([]);
	});

	it("emits a stylesheet declared in block.json as its own file", async () => {
		const { result, asset } = run("style.css", { style: "file:./style.css" });

		// Nothing is left for Vite to inject into the JavaScript bundle
		expect(await result).toEqual({ code: "", map: null });
		expect(asset("style.css")).toContain(".block");
		expect(asset("style.css")).toContain("color: red");
	});

	it("compiles SCSS and emits it with a .css extension", async () => {
		const { result, asset } = run("editor-style.scss", { style: [], editorStyle: ["file:./editor-style.css"] });

		expect(await result).toEqual({ code: "", map: null });
		expect(asset("editor-style.css")).toContain("color: #abcdef");
		expect(asset("editor-style.css")).toMatch(/\.editor \.inner\s*\{/);
	});

	it("ignores the query string Vite adds to module ids", async () => {
		const { result, asset } = run("style.css", { style: "file:./style.css" }, "?used");

		expect(await result).toEqual({ code: "", map: null });
		expect(asset("style.css")).toContain(".block");
	});

	it("keeps the folder structure of nested viewStyle files", async () => {
		const { result, asset } = run("frontend/view.css", { style: "", viewStyle: "file:./frontend/view.css" });

		expect(await result).toEqual({ code: "", map: null });
		expect(asset("frontend/view.css")).toContain("display: grid");
	});

	it("finds stylesheets in nested arrays and skips empty entries", async () => {
		const { result, asset } = run("extra.css", { style: ["", ["file:./extra.css"]] });

		expect(await result).toEqual({ code: "", map: null });
		expect(asset("extra.css")).toContain(".extra");
	});

	it("warns about a stylesheet that block.json doesn't declare and leaves it in the bundle", async () => {
		const { result, emitted, warnings } = run("extra.css", {
			style: "file:./style.css",
			editorStyle: "file:./editor-style.css",
			viewStyle: "file:./frontend/view.css",
		});

		expect(await result).toContain(".extra");
		expect(emitted).toEqual([]);
		expect(warnings).toEqual(["extra.css is not declared in block.json so WordPress will not load it"]);
	});

	it("matches stylesheets against a custom entryDir", async () => {
		// The block's src folder stands in for a theme's blocks/hero folder, built from the library root
		const plugin = createPluginContext();
		const entryDir = join(blockDir, "src");
		const result = await inDirectory(root, () =>
			transform.call(plugin.context, sources["style.css"], join(entryDir, "style.css"), { style: "file:./style.css" }, config, entryDir),
		);

		expect(result).toEqual({ code: "", map: null });
		expect(plugin.asset("style.css")).toContain(".block");
		expect(plugin.warnings).toEqual([]);
	});

	it("treats a missing block.json as declaring nothing", async () => {
		const { result, warnings } = run("style.css", null);

		expect(await result).toContain(".block");
		expect(warnings).toEqual(["style.css is not declared in block.json so WordPress will not load it"]);
	});
});
