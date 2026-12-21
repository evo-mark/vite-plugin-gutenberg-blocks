import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { runInNewContext } from "node:vm";
import { build, type Logger } from "vite";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { generateFileHash } from "../../src/utils";
import { addBlock, addThemeBlock, createLibrary, inDirectory, removeLibrary } from "../helpers";

const hasPhp = spawnSync("php", ["-v"]).status === 0;

let root: string;
let buildDir: string;
const warnings: string[] = [];

const logger: Logger = {
	info() {},
	warn(message) {
		warnings.push(message);
	},
	warnOnce(message) {
		warnings.push(message);
	},
	error(message) {
		throw new Error(message);
	},
	clearScreen() {},
	hasErrorLogged: () => false,
	hasWarned: false,
};

/**
 * Builds a block the way `vite build` does when run from `blockDir`
 */
async function buildBlock(blockDir: string, options: Parameters<typeof import("../../src/index").createViteBlock>[0] = {}) {
	await inDirectory(blockDir, async () => {
		// plugins.ts reads the working directory on import, so each block needs a fresh copy
		vi.resetModules();
		const { createViteBlock } = await import("../../src/index");
		await build({
			root: blockDir,
			configFile: false,
			logLevel: "warn",
			customLogger: logger,
			// Matches the `vite build --emptyOutDir` script in each block's package.json
			build: { emptyOutDir: true },
			plugins: [createViteBlock(options)],
		});
	});
}

const read = (...path: string[]) => readFileSync(join(buildDir, ...path), "utf-8");

const readAsset = (...path: string[]) => {
	const match = read(...path).match(/^<\?php return \["dependencies" => (\[.*\]), "version" => "(.*)"\];$/);
	return { dependencies: JSON.parse(match![1]) as string[], version: match![2] };
};

/**
 * Runs a built script with stand-ins for the globals WordPress provides
 */
function runScript(code: string, window: Record<string, unknown>) {
	runInNewContext(code, { window, console: { log: vi.fn() } });
}

beforeAll(async () => {
	// `vite build` runs in production mode. Vitest sets NODE_ENV to "test", which makes the React plugin
	// compile JSX for react/jsx-dev-runtime, a script WordPress doesn't provide
	vi.stubEnv("NODE_ENV", "production");

	root = createLibrary();
	buildDir = join(root, "build");
	await buildBlock(addBlock(root, "basic-block").blockDir);
	await buildBlock(addBlock(root, "minimal-block").blockDir);
});

afterAll(() => removeLibrary(root));

describe("building a block library", () => {
	it("writes each block to its own folder in the library's build folder", () => {
		expect(readdirSync(buildDir).sort()).toEqual(["basic-block", "blocks-manifest.php", "minimal-block"]);
		expect(readdirSync(join(buildDir, "basic-block")).sort()).toEqual([
			"block.json",
			"editor-style.css",
			"frontend",
			"index.asset.php",
			"index.css",
			"index.js",
			"render.php",
			"style.css",
			"view.asset.php",
			"view.js",
		]);
		expect(readdirSync(join(buildDir, "basic-block", "frontend")).sort()).toEqual([
			"script.asset.php",
			"script.js",
			"view-style.css",
		]);
	});

	it("copies block.json and PHP templates to the block root, not a src folder", () => {
		expect(read("basic-block", "block.json")).toContain('"name": "test/basic-block"');
		expect(read("basic-block", "render.php")).toBe('<?php echo "rendered";\n');
		expect(read("minimal-block", "template.php")).toBe('<?php echo "template";\n');
		expect(existsSync(join(buildDir, "basic-block", "src"))).toBe(false);
	});

	describe("the editor script", () => {
		it("lists the WordPress scripts it uses in index.asset.php", () => {
			const { dependencies, version } = readAsset("basic-block", "index.asset.php");

			expect(dependencies.sort()).toEqual(
				["lodash", "react", "react-jsx-runtime", "wp-block-editor", "wp-blocks", "wp-i18n"].sort(),
			);
			expect(version).toMatch(/^[a-f0-9]{32}$/);
		});

		it("is a self-contained iife with no imports or require() calls", () => {
			const code = read("basic-block", "index.js");

			expect(code).toMatch(/^\(function\(\)\{/);
			expect(code).not.toMatch(/\bimport\b|\brequire\(/);
		});

		it("doesn't inject any CSS", () => {
			const code = read("basic-block", "index.js");

			expect(code).not.toContain(".basic-block");
			expect(code).not.toContain(".undeclared");
		});

		it("registers the block using WordPress's globals when run", () => {
			const registerBlockType = vi.fn();
			const jsx = (type: string, props: object) => ({ type, props });

			runScript(read("basic-block", "index.js"), {
				wp: {
					blocks: { registerBlockType },
					blockEditor: { useBlockProps: () => ({ className: "wp-block-test-basic-block" }) },
					i18n: { __: (text: string) => `translated: ${text}` },
				},
				React: { useState: (initial: unknown) => [initial, vi.fn()] },
				lodash: { debounce: (callback: () => void) => callback },
				ReactJSXRuntime: { jsx, jsxs: jsx },
			});

			expect(registerBlockType).toHaveBeenCalledOnce();
			const [name, settings] = registerBlockType.mock.calls[0];
			expect(name).toBe("test/basic-block");
			expect(settings.save()).toBeNull();
			expect(settings.edit()).toEqual({
				type: "div",
				props: {
					className: "wp-block-test-basic-block",
					onClick: expect.any(Function),
					// @wordpress/icons isn't provided by WordPress, so it's bundled
					children: ["translated: Basic block label", " ", "BUNDLED_STAR_ICON", " ", 0],
				},
			});
		});

		it("builds a block without stylesheets or view scripts", () => {
			const registerBlockType = vi.fn();

			runScript(read("minimal-block", "index.js"), {
				wp: { blocks: { registerBlockType } },
				ReactJSXRuntime: { jsx: (type: string, props: object) => ({ type, props }) },
			});

			expect(registerBlockType.mock.calls[0][0]).toBe("test/minimal-block");
			expect(readAsset("minimal-block", "index.asset.php").dependencies.sort()).toEqual([
				"react-jsx-runtime",
				"wp-blocks",
			]);
		});
	});

	describe("view scripts", () => {
		it("lists their WordPress dependencies and content hash in their own asset file", () => {
			// esbuild loads imports in parallel, so the order varies between builds
			const view = readAsset("basic-block", "view.asset.php");
			expect(view.dependencies.sort()).toEqual(["wp-api-fetch", "wp-dom-ready"]);
			expect(view.version).toBe(generateFileHash(read("basic-block", "view.js")));
			expect(readAsset("basic-block", "frontend", "script.asset.php").dependencies.sort()).toEqual([
				"jquery",
				"react",
			]);
		});

		it("call default imports from @wordpress packages when run", () => {
			const apiFetch = vi.fn();

			runScript(read("basic-block", "view.js"), {
				wp: { domReady: (callback: () => void) => callback(), apiFetch },
			});

			expect(apiFetch).toHaveBeenCalledWith({ path: "/view/BUNDLED_STAR_ICON" });
		});

		it("use WordPress's React and jQuery when run", () => {
			const log = vi.fn();
			const React = { useEffect: () => {} };
			const jQuery = () => {};

			runInNewContext(read("basic-block", "frontend", "script.js"), { window: { React, jQuery }, console: { log } });

			expect(log).toHaveBeenCalledWith(React.useEffect, jQuery);
		});
	});

	describe("stylesheets", () => {
		it("emits each stylesheet declared in block.json under its declared name", () => {
			expect(read("basic-block", "style.css")).toContain("color: rgb(1, 2, 3)");
			expect(read("basic-block", "frontend", "view-style.css")).toContain("display: flex");
		});

		it("compiles SCSS", () => {
			const css = read("basic-block", "editor-style.css");

			expect(css).toContain("color: #123456");
			expect(css).toMatch(/\.basic-editor \.inner\s*\{/);
			expect(css).not.toContain("$accent");
		});

		it("warns about a stylesheet block.json doesn't declare, and bundles it into index.css", () => {
			expect(warnings).toEqual([
				expect.stringContaining("undeclared.css is not declared in block.json so WordPress will not load it"),
			]);
			expect(read("basic-block", "index.css")).toContain(".undeclared");
		});
	});

	describe("blocks-manifest.php", () => {
		it("contains every block in the library", () => {
			const manifest = read("blocks-manifest.php");

			expect(manifest).toMatch(/^<\?php\n/);
			expect(manifest).toContain("'basic-block' => [");
			expect(manifest).toContain("'minimal-block' => [");
		});

		it.skipIf(!hasPhp)("loads in PHP as every block's block.json", () => {
			const result = spawnSync("php", ["-r", "echo json_encode(require $argv[1]);", join(buildDir, "blocks-manifest.php")], {
				encoding: "utf-8",
			});

			expect(JSON.parse(result.stdout)).toEqual({
				"basic-block": JSON.parse(read("basic-block", "block.json")),
				"minimal-block": JSON.parse(read("minimal-block", "block.json")),
			});
		});
	});
});

describe("the outDir option", () => {
	it("builds the block into a folder named after it inside outDir", async () => {
		const library = createLibrary();
		try {
			const { blockDir } = addBlock(library, "minimal-block");
			const outDir = join(library, "custom-output");

			await buildBlock(blockDir, { outDir });

			expect(readdirSync(join(outDir, "minimal-block")).sort()).toEqual([
				"block.json",
				"index.asset.php",
				"index.js",
				"template.php",
			]);
			expect(existsSync(join(outDir, "blocks-manifest.php"))).toBe(true);
			expect(existsSync(join(library, "build"))).toBe(false);
		} finally {
			removeLibrary(library);
		}
	});
});

describe("the entryDir option", () => {
	let library: string;
	let themeDir: string;
	let themeBuild: string;
	const readTheme = (...path: string[]) => readFileSync(join(themeBuild, ...path), "utf-8");

	beforeAll(async () => {
		library = createLibrary();
		addThemeBlock(library, "basic-block", "hero");
		themeDir = addThemeBlock(library, "minimal-block", "card");
		themeBuild = join(themeDir, "build");

		// Both blocks are built from the theme folder, as a theme's build script would
		await buildBlock(themeDir, { entryDir: "blocks/hero", outDir: themeBuild });
		await buildBlock(themeDir, { entryDir: "blocks/card", outDir: themeBuild });
	});

	afterAll(() => removeLibrary(library));

	it("builds each block into a folder named after its entryDir", () => {
		expect(readdirSync(themeBuild).sort()).toEqual(["blocks-manifest.php", "card", "hero"]);
		expect(readdirSync(join(themeBuild, "hero")).sort()).toEqual(readdirSync(join(buildDir, "basic-block")).sort());
		expect(readdirSync(join(themeBuild, "card")).sort()).toEqual(readdirSync(join(buildDir, "minimal-block")).sort());
	});

	it("copies block.json and PHP templates from entryDir to the block root", () => {
		expect(readTheme("hero", "block.json")).toContain('"name": "test/basic-block"');
		expect(readTheme("hero", "render.php")).toBe('<?php echo "rendered";\n');
		expect(readTheme("card", "template.php")).toBe('<?php echo "template";\n');
	});

	it("emits the stylesheets declared in entryDir's block.json", () => {
		expect(readTheme("hero", "style.css")).toContain("color: rgb(1, 2, 3)");
		expect(readTheme("hero", "editor-style.css")).toContain("color: #123456");
		expect(readTheme("hero", "frontend", "view-style.css")).toContain("display: flex");
	});

	it("builds working view scripts from entryDir", () => {
		const apiFetch = vi.fn();

		runScript(readTheme("hero", "view.js"), { wp: { domReady: (callback: () => void) => callback(), apiFetch } });

		expect(apiFetch).toHaveBeenCalledWith({ path: "/view/BUNDLED_STAR_ICON" });
		expect(readTheme("hero", "view.asset.php")).toMatch(/"wp-api-fetch"/);
		expect(readTheme("hero", "view.asset.php")).toMatch(/"wp-dom-ready"/);
	});

	it("produces the same editor script as the default layout", () => {
		expect(readTheme("hero", "index.js")).toBe(read("basic-block", "index.js"));
		expect(readTheme("hero", "index.asset.php")).toBe(read("basic-block", "index.asset.php"));
	});

	it("lists every block in the manifest", () => {
		const manifest = readTheme("blocks-manifest.php");

		expect(manifest).toContain("'hero' => [");
		expect(manifest).toContain("'card' => [");
	});
});

