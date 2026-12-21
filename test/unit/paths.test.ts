import { join, resolve } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { resolveBlockPaths, toRelative } from "../../src/paths";

const blockDir = resolve("/library/development/packages/my-block");
const themeDir = resolve("/site/wp-content/themes/my-theme");

describe("resolveBlockPaths", () => {
	describe("without entryDir", () => {
		beforeEach(() => {
			vi.spyOn(process, "cwd").mockReturnValue(blockDir);
		});

		it("reads the block from src and names its build folder after the working folder", () => {
			expect(resolveBlockPaths()).toEqual({
				cwd: blockDir,
				entryDir: join(blockDir, "src"),
				blockName: "my-block",
			});
		});

		it("treats an explicit 'src' the same as the default", () => {
			expect(resolveBlockPaths("src")).toEqual(resolveBlockPaths());
			expect(resolveBlockPaths("./src/")).toEqual(resolveBlockPaths());
		});

		it("treats an empty entryDir as the default", () => {
			expect(resolveBlockPaths("")).toEqual(resolveBlockPaths());
		});
	});

	describe("with entryDir", () => {
		beforeEach(() => {
			vi.spyOn(process, "cwd").mockReturnValue(themeDir);
		});

		it("reads the block from entryDir and names its build folder after it", () => {
			expect(resolveBlockPaths("blocks/hero")).toEqual({
				cwd: themeDir,
				entryDir: join(themeDir, "blocks", "hero"),
				blockName: "hero",
			});
		});

		it("ignores a trailing slash", () => {
			expect(resolveBlockPaths("blocks/hero/").blockName).toBe("hero");
		});

		it("accepts an absolute entryDir", () => {
			const absolute = resolve("/elsewhere/blocks/card");

			expect(resolveBlockPaths(absolute)).toMatchObject({ entryDir: absolute, blockName: "card" });
		});
	});
});

describe("toRelative", () => {
	it("returns a path relative to the working directory, with forward slashes", () => {
		vi.spyOn(process, "cwd").mockReturnValue(themeDir);

		expect(toRelative(join(themeDir, "blocks", "hero", "view.js"))).toBe("blocks/hero/view.js");
	});

	it("accepts the folder to be relative to", () => {
		expect(toRelative(join(blockDir, "src", "render.php"), blockDir)).toBe("src/render.php");
	});
});
