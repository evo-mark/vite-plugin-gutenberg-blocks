import { resolve } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { viteStaticCopy, react } = vi.hoisted(() => ({
	viteStaticCopy: vi.fn((_options?: unknown) => ({ name: "static-copy" })),
	react: vi.fn((_options?: unknown) => ({ name: "react" })),
}));

vi.mock("vite-plugin-static-copy", () => ({ viteStaticCopy }));
vi.mock("@vitejs/plugin-react", () => ({ default: react }));

const blockDir = resolve("/library/development/packages/my-block");

describe("generatePlugins", () => {
	beforeEach(() => {
		vi.spyOn(process, "cwd").mockReturnValue(blockDir);
		viteStaticCopy.mockClear();
		react.mockClear();
	});

	const load = async () => (await import("../../src/plugins")).default;

	it("returns the static copy and React plugins", async () => {
		const generatePlugins = await load();

		expect(generatePlugins()).toEqual([{ name: "static-copy" }, { name: "react" }]);
	});

	it("copies block.json and PHP templates to the block's build root", async () => {
		const generatePlugins = await load();

		generatePlugins();

		expect(viteStaticCopy).toHaveBeenCalledWith({
			silent: true,
			targets: [
				{ src: resolve(blockDir, "src/block.json"), dest: ".", rename: { stripBase: true } },
				{ src: resolve(blockDir, "src/*.php"), dest: ".", rename: { stripBase: true } },
			],
		});
	});

	it("copies from a custom entryDir", async () => {
		const generatePlugins = await load();
		const entryDir = resolve("/site/themes/my-theme/blocks/hero");

		generatePlugins({ entryDir });

		expect(viteStaticCopy.mock.calls[0][0]).toMatchObject({
			targets: [{ src: resolve(entryDir, "block.json") }, { src: resolve(entryDir, "*.php") }],
		});
	});

	it("compiles JSX with React's automatic runtime", async () => {
		const generatePlugins = await load();

		generatePlugins();

		expect(react).toHaveBeenCalledWith({ jsxRuntime: "automatic", jsxImportSource: "react" });
	});
});
