import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolveConfig } from "vite";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { addBlock, addThemeBlock, createLibrary, createPluginContext, inDirectory, removeLibrary, type BlockFixture } from "../helpers";

let block: BlockFixture;

beforeEach(() => {
	block = addBlock(createLibrary(), "basic-block");
	vi.resetModules();
});

afterEach(() => removeLibrary(block.root));

/**
 * Creates the plugin from the block folder, as Vite would when loading the block's vite.config.js
 */
const createPlugins = (options?: Parameters<typeof import("../../src/index").createViteBlock>[0]) =>
	inDirectory(block.blockDir, async () => {
		const { createViteBlock } = await import("../../src/index");
		const plugins = createViteBlock(options) as any[];
		return { plugins, globals: plugins[0], main: plugins[1] };
	});

describe("createViteBlock", () => {
	it("returns the globals and main plugins, followed by the copy and React plugins", async () => {
		const { plugins, globals, main } = await createPlugins();
		// The same module instance the plugin imported, since modules are reset between tests
		const { load, resolveId } = await import("../../src/globals");

		expect(globals).toMatchObject({ name: "vite-plugin-gutenberg-blocks:globals", enforce: "pre" });
		expect(globals.resolveId).toBe(resolveId);
		expect(globals.load).toBe(load);
		expect(main.name).toBe("vite-plugin-gutenberg-blocks");
		expect(plugins.length).toBeGreaterThan(2);
	});

	it("throws when the block has no src/block.json", async () => {
		mkdirSync(join(block.root, "empty"));

		await expect(
			inDirectory(join(block.root, "empty"), async () => (await import("../../src/index")).createViteBlock()),
		).rejects.toThrow(/block\.json/);
	});

	describe("config", () => {
		it.each([
			["/custom/out", "/custom/out/basic-block"],
			["/custom/out/", "/custom/out/basic-block"],
			["C:\\custom\\out\\", "C:\\custom\\out\\basic-block"],
		])("puts the block in its own folder inside outDir %s", async (outDir, expected) => {
			const { main } = await createPlugins({ outDir });

			expect(await inDirectory(block.blockDir, () => main.config().build.outDir)).toBe(expected);
		});

		it("builds into the library's build folder by default", async () => {
			const { main } = await createPlugins();

			expect(await inDirectory(block.blockDir, () => main.config().build.outDir)).toBe(
				join(block.buildDir, "basic-block"),
			);
		});
	});

	describe("buildStart", () => {
		const input = () => ({ input: [join(block.blockDir, "src", "index.jsx")] });

		const runBuildStart = async (options?: { watch?: string[] }) => {
			const { main } = await createPlugins(options);
			const plugin = createPluginContext();
			main.configResolved({ build: { outDir: join(block.buildDir, "basic-block") } });
			await inDirectory(block.blockDir, () => main.buildStart.call(plugin.context, input()));
			return plugin;
		};

		const editBlockJson = (change: (json: any) => void) => {
			const path = join(block.blockDir, "src", "block.json");
			const json = JSON.parse(readFileSync(path, "utf-8"));
			change(json);
			writeFileSync(path, JSON.stringify(json));
		};

		it("watches block.json and every PHP file in the source folder", async () => {
			writeFileSync(join(block.blockDir, "src", "helpers.php"), "<?php\n");

			const { watched } = await runBuildStart();

			// template.php doesn't exist yet, but is watched so creating it triggers a rebuild
			expect(watched.slice(0, 4)).toEqual([
				"./src/block.json",
				"./src/template.php",
				"./src/render.php",
				"./src/helpers.php",
			]);
		});

		it("watches the files passed in the watch option as well", async () => {
			const { watched } = await runBuildStart({ watch: ["./partials/card.php", "./src/render.php"] });

			expect(watched.slice(0, 4)).toEqual([
				"./src/block.json",
				"./src/template.php",
				"./src/render.php",
				"./partials/card.php",
			]);
		});

		it("sideloads the block's view scripts into the output folder", async () => {
			const { emitted } = await runBuildStart();

			expect(emitted.map((file) => file.fileName)).toEqual(
				expect.arrayContaining(["view.js", "view.asset.php", "frontend/script.js", "frontend/script.asset.php"]),
			);
		});

		it("re-reads block.json on every build, so view scripts added in watch mode are built", async () => {
			const { main } = await createPlugins();
			main.configResolved({ build: { outDir: join(block.buildDir, "basic-block") } });
			await inDirectory(block.blockDir, () => main.buildStart.call(createPluginContext().context, input()));

			writeFileSync(join(block.blockDir, "src", "added-view.js"), "console.log('added');\n");
			editBlockJson((json) => json.viewScript.push("file:./added-view.js"));
			const rebuild = createPluginContext();
			await inDirectory(block.blockDir, () => main.buildStart.call(rebuild.context, input()));

			expect(rebuild.asset("added-view.js")).toContain("added");
			expect(rebuild.asset("added-view.asset.php")).toBeDefined();
		});

		it("uses the re-read block.json to decide which stylesheets are declared", async () => {
			const { main } = await createPlugins();
			const config = await resolveConfig({ root: block.blockDir, configFile: false, logLevel: "silent" }, "build");
			main.configResolved(config);
			const extraCss = join(block.blockDir, "src", "extra.css");
			writeFileSync(extraCss, ".extra { color: blue; }\n");

			editBlockJson((json) => json.style.push("file:./extra.css"));
			const rebuild = createPluginContext();
			await inDirectory(block.blockDir, async () => {
				await main.buildStart.call(rebuild.context, input());
				await main.transform.call(rebuild.context, ".extra { color: blue; }", extraCss);
			});

			expect(rebuild.asset("extra.css")).toContain(".extra");
			expect(rebuild.warnings).toEqual([]);
		});

		it("fails the build with a clear message when block.json stops being valid JSON", async () => {
			const { main } = await createPlugins();
			main.configResolved({ build: { outDir: join(block.buildDir, "basic-block") } });
			writeFileSync(join(block.blockDir, "src", "block.json"), "{ not json");

			await expect(
				inDirectory(block.blockDir, () => main.buildStart.call(createPluginContext().context, input())),
			).rejects.toThrow(/^Could not read src\/block\.json: /);
		});
	});

	describe("transform", () => {
		it("leaves non-stylesheets alone", async () => {
			const { main } = await createPlugins();
			const plugin = createPluginContext();

			expect(await main.transform.call(plugin.context, "code", join(block.blockDir, "src", "edit.jsx"))).toBeUndefined();
			expect(plugin.emitted).toEqual([]);
		});
	});

	describe("generateBundle", () => {
		it("adds the dependencies option to index.asset.php", async () => {
			const { main } = await createPlugins({ dependencies: ["custom-editor-script"] });
			const plugin = createPluginContext();

			main.generateBundle.call(plugin.context, {}, {
				"index.js": { type: "chunk", code: "x", imports: ["@wordpress/blocks"], moduleIds: [] },
			});

			expect(plugin.asset("index.asset.php")).toContain('["wp-blocks","custom-editor-script"]');
		});

		it("adds no extra dependencies by default", async () => {
			const { main } = await createPlugins();
			const plugin = createPluginContext();

			main.generateBundle.call(plugin.context, {}, { "index.js": { type: "chunk", code: "x", imports: [], moduleIds: [] } });

			expect(plugin.asset("index.asset.php")).toContain('"dependencies" => []');
		});
	});

	describe("closeBundle", () => {
		const originalGetActiveHandles = (process as any)._getActiveHandles;

		afterEach(() => {
			(process as any)._getActiveHandles = originalGetActiveHandles;
		});

		const runCloseBundle = async () => {
			const { main } = await createPlugins();
			const plugin = createPluginContext();
			const outDir = join(block.buildDir, "basic-block");
			mkdirSync(outDir, { recursive: true });
			writeFileSync(join(outDir, "block.json"), JSON.stringify({ name: "test/basic-block" }));
			main.configResolved({ build: { outDir } });
			main.closeBundle.call(plugin.context);
			return plugin;
		};

		it("writes blocks-manifest.php into the build folder", async () => {
			await runCloseBundle();

			expect(readFileSync(join(block.buildDir, "blocks-manifest.php"), "utf-8")).toContain(
				"'name' => 'test/basic-block'",
			);
		});

		it("kills the dart-sass process left running by Sass, and nothing else", async () => {
			const sass = { spawnfile: "/node_modules/sass-embedded/dart-sass/sass", kill: vi.fn() };
			const other = { spawnfile: "/usr/bin/git", kill: vi.fn() };
			(process as any)._getActiveHandles = () => [null, {}, other, sass];

			await runCloseBundle();

			expect(sass.kill).toHaveBeenCalledOnce();
			expect(other.kill).not.toHaveBeenCalled();
		});

		it("still works when Node doesn't provide process._getActiveHandles", async () => {
			(process as any)._getActiveHandles = undefined;

			await expect(runCloseBundle()).resolves.toBeDefined();
		});
	});

	describe("the entryDir option", () => {
		let themeDir: string;

		beforeEach(() => {
			themeDir = addThemeBlock(block.root, "basic-block", "hero");
		});

		const createThemePlugins = (options: Parameters<typeof import("../../src/index").createViteBlock>[0]) =>
			inDirectory(themeDir, async () => {
				const { createViteBlock } = await import("../../src/index");
				return (createViteBlock(options) as any[])[1];
			});

		it("builds index.jsx from entryDir into a folder named after it", async () => {
			const main = await createThemePlugins({ entryDir: "blocks/hero", outDir: join(themeDir, "build") });
			const { build } = await inDirectory(themeDir, () => main.config());

			expect(build.lib.entry).toBe(join(themeDir, "blocks", "hero", "index.jsx"));
			expect(build.outDir).toBe(join(themeDir, "build", "hero"));
		});

		it("watches block.json and the PHP templates in entryDir", async () => {
			const main = await createThemePlugins({ entryDir: "blocks/hero" });
			const plugin = createPluginContext();
			main.configResolved({ build: { outDir: join(themeDir, "build", "hero") } });

			await inDirectory(themeDir, () =>
				main.buildStart.call(plugin.context, { input: [join(themeDir, "blocks", "hero", "index.jsx")] }),
			);

			expect(plugin.watched.slice(0, 3)).toEqual([
				"./blocks/hero/block.json",
				"./blocks/hero/template.php",
				"./blocks/hero/render.php",
			]);
			expect(plugin.emitted.map((file) => file.fileName)).toContain("view.js");
		});

		it("throws when entryDir has no block.json", async () => {
			await expect(createThemePlugins({ entryDir: "blocks/missing" })).rejects.toThrow(/blocks[\\/]missing[\\/]block\.json/);
		});
	});
});
