import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sideload } from "../../src/buildStart";
import { generateFileHash } from "../../src/utils";
import { addBlock, addThemeBlock, createLibrary, createPluginContext, inDirectory, removeLibrary, type BlockFixture } from "../helpers";

let block: BlockFixture;

beforeAll(() => {
	block = addBlock(createLibrary(), "basic-block");
});

afterAll(() => removeLibrary(block.root));

const parseAsset = (source: string) => {
	const match = source.match(/^<\?php return \["dependencies" => (\[.*\]), "version" => "(.*)"\];$/);
	return { dependencies: JSON.parse(match![1]) as string[], version: match![2] };
};

const runSideload = async (blockJson: any) => {
	const plugin = createPluginContext();
	const result = await inDirectory(block.blockDir, () =>
		sideload.call(plugin.context, blockJson, join(block.buildDir, "basic-block")),
	);
	return { ...plugin, result };
};

describe("sideload", () => {
	it("does nothing without a block.json", async () => {
		const { result, emitted, watched } = await runSideload(undefined);

		expect(result).toBe(true);
		expect(emitted).toEqual([]);
		expect(watched).toEqual([]);
	});

	it("does nothing when block.json has no scripts", async () => {
		const { emitted } = await runSideload({ editorScript: "file:./index.js" });

		expect(emitted).toEqual([]);
	});

	describe("with the fixture's viewScript and script", () => {
		let run: Awaited<ReturnType<typeof runSideload>>;

		beforeAll(async () => {
			run = await runSideload(JSON.parse(readFileSync(join(block.blockDir, "src", "block.json"), "utf-8")));
		});

		it("builds each file: script and its asset file, and skips script handles", () => {
			expect(run.emitted.map((file) => file.fileName).sort()).toEqual([
				"frontend/script.asset.php",
				"frontend/script.js",
				"view.asset.php",
				"view.js",
			]);
		});

		it("watches each script and the local files it bundles", () => {
			expect(run.watched).toEqual(
				expect.arrayContaining([
					"./src/view.js",
					"./src/lib/helper.js",
					"./node_modules/@wordpress/icons/index.js",
					"./src/frontend/script.js",
				]),
			);
			// Neither the entry itself nor the virtual WordPress modules are watched a second time
			expect(run.watched.filter((file) => file === "./src/view.js")).toHaveLength(1);
			expect(run.watched.some((file) => file.includes("wordpress-alias"))).toBe(false);
		});

		it("maps @wordpress imports to their window globals, including default imports", () => {
			const view = run.asset("view.js")!;

			expect(view).toContain("module.exports = window.wp.domReady;");
			expect(view).toContain("module.exports = window.wp.apiFetch;");
		});

		it("bundles @wordpress packages WordPress doesn't provide", () => {
			const view = run.asset("view.js")!;

			expect(view).toContain("BUNDLED_STAR_ICON");
			expect(view).not.toContain("window.wp.icons");
		});

		it("maps the static externals to their window globals", () => {
			const script = run.asset("frontend/script.js")!;

			expect(script).toContain("module.exports = window.React;");
			expect(script).toContain("module.exports = window.jQuery;");
		});

		it("lists each script's WordPress dependencies and hash in its asset file", () => {
			const view = parseAsset(run.asset("view.asset.php")!);
			const script = parseAsset(run.asset("frontend/script.asset.php")!);

			expect(view.dependencies.sort()).toEqual(["wp-api-fetch", "wp-dom-ready"]);
			expect(view.version).toBe(generateFileHash(run.asset("view.js")!));
			expect(script.dependencies.sort()).toEqual(["jquery", "react"]);
			expect(script.version).toBe(generateFileHash(run.asset("frontend/script.js")!));
		});
	});

	describe("with a custom entryDir", () => {
		let themeRoot: string;
		let run: ReturnType<typeof createPluginContext>;

		beforeAll(async () => {
			themeRoot = createLibrary();
			const themeDir = addThemeBlock(themeRoot, "basic-block", "hero");
			const entryDir = join(themeDir, "blocks", "hero");
			run = createPluginContext();
			await inDirectory(themeDir, () =>
				sideload.call(
					run.context,
					JSON.parse(readFileSync(join(entryDir, "block.json"), "utf-8")),
					join(themeDir, "build", "hero"),
					entryDir,
				),
			);
		});

		afterAll(() => removeLibrary(themeRoot));

		it("builds the scripts from entryDir", () => {
			expect(run.emitted.map((file) => file.fileName).sort()).toEqual([
				"frontend/script.asset.php",
				"frontend/script.js",
				"view.asset.php",
				"view.js",
			]);
			expect(run.asset("view.js")).toContain("BUNDLED_STAR_ICON");
		});

		it("watches the scripts by their path from the working directory", () => {
			expect(run.watched).toEqual(
				expect.arrayContaining([
					"./blocks/hero/view.js",
					"./blocks/hero/lib/helper.js",
					"./node_modules/@wordpress/icons/index.js",
					"./blocks/hero/frontend/script.js",
				]),
			);
			expect(run.watched.filter((file) => file === "./blocks/hero/view.js")).toHaveLength(1);
		});
	});
});
