import type { PluginContext, InputOptions, OutputOptions } from "rollup";
import type { ResolvedConfig } from "vite";

import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { sideload } from "./buildStart.js";
import { config } from "./config.js";
import { generateBundle, type ChunkInfo, type AssetInfo } from "./generateBundle.js";
import { load, resolveId } from "./globals.js";
import { writeBlocksManifest } from "./manifest.js";
import { resolveBlockPaths, toRelative } from "./paths.js";
import generatePlugins from "./plugins.js";
import { transform, type WordpressBlockJson } from "./transform.js";

interface PluginConfig {
	/**
	 * Extra files that trigger a rebuild in watch mode. block.json and the PHP files in the entry folder
	 * are always watched, so list only files outside it
	 */
	watch?: string[];
	/** The folder to build into. Each block goes in its own folder inside it */
	outDir?: string;
	/** Script handles to add to index.asset.php, for dependencies the bundle can't detect */
	dependencies?: string[];
	/**
	 * The folder holding block.json and index.jsx, relative to the folder Vite runs from. Defaults to
	 * "src". When set, the block's build folder is named after this folder: "blocks/hero" builds to hero
	 */
	entryDir?: string;
}

let _config: ResolvedConfig;

export const createViteBlock = (pluginConfig = {} as PluginConfig) => {
	const paths = resolveBlockPaths(pluginConfig.entryDir);
	let rootDirectory: string;
	let outputDirectory: string;
	const blockJsonPath = join(paths.entryDir, "block.json");
	const readBlockJson = (): WordpressBlockJson => JSON.parse(readFileSync(blockJsonPath, "utf-8"));
	// Read now so a missing block.json fails straight away, then again at the start of every build, so
	// changes made in watch mode decide which view scripts and stylesheets are built
	let blockFile = readBlockJson();

	const { watch = [], outDir = null, dependencies = [] } = pluginConfig;

	/**
	 * The files static-copy copies to the build folder, plus template.php and render.php so they're
	 * picked up if they're created later, and any files from the watch option
	 */
	const watchedFiles = () => {
		const phpFiles = readdirSync(paths.entryDir).filter((file) => file.endsWith(".php"));
		const sourceFiles = ["block.json", "template.php", "render.php", ...phpFiles.sort()].map(
			(file) => "./" + toRelative(join(paths.entryDir, file), paths.cwd),
		);
		return [...new Set([...sourceFiles, ...watch])];
	};

	const normalisedOut = outDir && !/[\\/]$/.test(outDir) ? outDir + "/" : outDir;

	return [
		{
			// Runs before Vite's resolver, which would otherwise bundle the copies in node_modules
			name: "vite-plugin-gutenberg-blocks:globals",
			enforce: "pre" as const,
			resolveId,
			load,
		},
		{
			name: "vite-plugin-gutenberg-blocks",
			config: () => config({ outDir: normalisedOut, paths }),
			configResolved(config: ResolvedConfig) {
				_config = config;
				outputDirectory = config.build.outDir;
			},
			buildStart: async function (this: PluginContext, options: InputOptions) {
				rootDirectory = options.input[0].substring(0, options.input[0].lastIndexOf("/"));
				watchedFiles().forEach((file) => this.addWatchFile(file));

				try {
					blockFile = readBlockJson();
				} catch (error) {
					this.error(`Could not read ${toRelative(blockJsonPath, paths.cwd)}: ${(error as Error).message}`);
				}

				await sideload.call(this, blockFile, outputDirectory, paths.entryDir);
			},

			transform: function (code: string, id: string) {
				return transform.call(this, code, id, blockFile, _config, paths.entryDir);
			},
			generateBundle: function (options: OutputOptions, bundle: { [fileName: string]: ChunkInfo | AssetInfo }) {
				generateBundle.call(this, options, bundle, dependencies);
			},
			closeBundle(this: PluginContext) {
				// Every block's output folder sits side by side in the build folder
				writeBlocksManifest.call(this, dirname(outputDirectory));

				if (process && (process as any)._getActiveHandles) {
					for (const handle of (process as any)._getActiveHandles()) {
						if (handle?.spawnfile?.includes("dart-sass")) {
							handle.kill();
						}
					}
				}
			},
		},
		...generatePlugins({ entryDir: paths.entryDir }),
	];
};
