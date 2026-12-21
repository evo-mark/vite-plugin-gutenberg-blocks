import { viteStaticCopy } from "vite-plugin-static-copy";
import react from "@vitejs/plugin-react";
import { resolve } from "node:path";
import { resolveBlockPaths } from "./paths.js";

/* *********************************************
 * External plugins required for the build process
 * ******************************************* */

const generatePlugins = ({ entryDir = resolveBlockPaths().entryDir }: { entryDir?: string } = {}) => {
	const pluginCopy = viteStaticCopy({
		silent: true,
		targets: [
			// Since they're not imported into the bundle, we need to copy these files manually
			{
				src: resolve(entryDir, "block.json"),
				dest: ".",
				// v4 keeps the source folders by default, but WordPress expects these at the block root
				rename: { stripBase: true },
			},
			{
				src: resolve(entryDir, "*.php"),
				dest: ".",
				rename: { stripBase: true },
			},
		],
	});

	// JSX compiles to react/jsx-runtime imports, which map to WordPress's react-jsx-runtime script
	const pluginReact = react({
		jsxRuntime: "automatic",
		jsxImportSource: "react",
	});

	return [pluginCopy, pluginReact];
};

export default generatePlugins;
