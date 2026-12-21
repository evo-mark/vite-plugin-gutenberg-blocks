import { resolve } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { config } from "../../src/config";
import { resolveBlockPaths } from "../../src/paths";

const blockDir = resolve("/library/development/packages/my-block");

describe("config", () => {
	beforeEach(() => {
		vi.spyOn(process, "cwd").mockReturnValue(blockDir);
	});

	it("builds src/index.jsx as a single iife named index.js", () => {
		const { lib } = config().build;

		expect(lib.entry).toBe(resolve(blockDir, "src/index.jsx"));
		expect(lib.formats).toEqual(["iife"]);
		expect(lib.fileName()).toBe("index.js");
		expect(lib.cssFileName).toBe("index");
	});

	it("builds into the library's build folder by default", () => {
		expect(config().build.outDir).toBe(resolve("/library/build/my-block"));
	});

	it("builds into a folder named after the block inside a custom outDir", () => {
		expect(config({ outDir: "/custom/out/" }).build.outDir).toBe("/custom/out/my-block");
	});

	it("builds a custom entryDir's index.jsx into a folder named after it", () => {
		const themeDir = resolve("/site/themes/my-theme");
		vi.spyOn(process, "cwd").mockReturnValue(themeDir);
		const { build } = config({ outDir: "/site/themes/my-theme/build/", paths: resolveBlockPaths("blocks/hero") });

		expect(build.lib.entry).toBe(resolve(themeDir, "blocks/hero/index.jsx"));
		expect(build.outDir).toBe("/site/themes/my-theme/build/hero");
	});

	it("keeps stylesheets out of the JavaScript bundle", () => {
		const { build } = config();

		expect(build.cssCodeSplit).toBe(false);
		expect(build.minify).toBe(true);
		expect(build.target).toBe("es2020");
	});

	it("replaces process.env.NODE_ENV with the current value", () => {
		vi.stubEnv("NODE_ENV", "production");

		expect(config().define).toEqual({ "process.env.NODE_ENV": '"production"' });
	});
});
