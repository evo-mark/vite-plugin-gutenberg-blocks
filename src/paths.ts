import { basename, relative, resolve, sep } from "node:path";

export interface BlockPaths {
	/** The folder Vite runs from */
	cwd: string;
	/** The absolute path of the folder holding the block's block.json and index.jsx */
	entryDir: string;
	/** The name of the block's folder inside the build folder */
	blockName: string;
}

/**
 * Works out where a block's source lives and what its build folder is called.
 *
 * By default the source is in `src` and the build folder is named after the folder Vite runs from, so
 * development/packages/my-block builds to build/my-block. With a custom `entryDir`, such as
 * "blocks/hero" in a theme, the build folder is named after that folder instead: hero
 */
export const resolveBlockPaths = (entryDir?: string): BlockPaths => {
	const cwd = process.cwd();
	const defaultEntryDir = resolve(cwd, "src");
	const resolvedEntryDir = entryDir ? resolve(cwd, entryDir) : defaultEntryDir;

	return {
		cwd,
		entryDir: resolvedEntryDir,
		blockName: basename(resolvedEntryDir === defaultEntryDir ? cwd : resolvedEntryDir),
	};
};

/**
 * A path relative to the working directory, written with forward slashes the way Rollup and esbuild
 * report them: "src/view.js" rather than an absolute path
 */
export const toRelative = (path: string, cwd = process.cwd()) => relative(cwd, path).split(sep).join("/");
