import { resolve } from "node:path";
import { resolveBlockPaths, type BlockPaths } from "./paths.js";

/**
 * config
 *
 * Provides Vite config settings required to build Gutenberg blocks
 *
 * @see https://vitejs.dev/guide/api-plugin.html#config
 */
export const config = ({ outDir = null, paths = resolveBlockPaths() }: { outDir?: string | null; paths?: BlockPaths } = {}) => {
	const { cwd, entryDir, blockName } = paths;

	return {
		define: { "process.env.NODE_ENV": `"${process.env.NODE_ENV}"` },
		build: {
			lib: {
				entry: resolve(entryDir, "index.jsx"),
				name: "index",
				formats: ["iife"],
				fileName: () => "index.js",
				// Where Vite bundles any stylesheets not declared in block.json
				cssFileName: "index",
			},
			outDir: outDir ? outDir + blockName : resolve(cwd, "../../../build/" + blockName),
			rollupOptions: {},
			target: "es2020",
			minify: true,
			// Stylesheets declared in block.json are emitted by the transform hook. Without code
			// splitting, Vite neither injects CSS into the iife nor writes an empty CSS bundle
			cssCodeSplit: false,
		},
	};
};
