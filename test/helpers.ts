import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const fixturesDir = resolve(dirname(fileURLToPath(import.meta.url)), "fixtures");

export interface BlockFixture {
	/** The block library root, which holds the shared build folder */
	root: string;
	/** The block's own folder, which the plugin expects as the working directory */
	blockDir: string;
	/** Where the plugin writes every block by default */
	buildDir: string;
}

/**
 * Creates an empty block library in a temporary folder, laid out like one made with `init`:
 * <root>/development/packages/<block>, with builds going to <root>/build/<block>
 */
export function createLibrary(): string {
	return mkdtempSync(join(tmpdir(), "vite-plugin-gutenberg-blocks-"));
}

/**
 * Copies a fixture block into a library, as development/packages/<blockName>
 */
export function addBlock(root: string, fixture: string, blockName = fixture): BlockFixture {
	const blockDir = join(root, "development", "packages", blockName);
	cpSync(join(fixturesDir, fixture), blockDir, { recursive: true });
	addIconsPackage(blockDir);

	return { root, blockDir, buildDir: join(root, "build") };
}

/**
 * Copies a fixture block's source into a theme, as <root>/theme/blocks/<folder>, for blocks built from
 * the theme folder with the entryDir option. Returns the theme folder
 */
export function addThemeBlock(root: string, fixture: string, folder: string): string {
	const themeDir = join(root, "theme");
	cpSync(join(fixturesDir, fixture, "src"), join(themeDir, "blocks", folder), { recursive: true });
	addIconsPackage(themeDir);
	return themeDir;
}

/**
 * A stand-in for a @wordpress package WordPress doesn't provide, so it must be bundled. Written here
 * rather than committed because .gitignore excludes node_modules
 */
function addIconsPackage(dir: string) {
	const icons = join(dir, "node_modules", "@wordpress", "icons");
	mkdirSync(icons, { recursive: true });
	writeFileSync(join(icons, "package.json"), JSON.stringify({ name: "@wordpress/icons", main: "index.js" }));
	writeFileSync(join(icons, "index.js"), 'export const starIcon = "BUNDLED_STAR_ICON";\n');
}

export function removeLibrary(root: string) {
	rmSync(root, { recursive: true, force: true });
}

/**
 * Runs a callback with the working directory set to `dir`, restoring it afterwards
 */
export async function inDirectory<T>(dir: string, callback: () => T | Promise<T>): Promise<T> {
	const previous = process.cwd();
	process.chdir(dir);
	try {
		return await callback();
	} finally {
		process.chdir(previous);
	}
}

/**
 * A minimal stand-in for Rollup's plugin context, recording what the plugin does with it
 */
export function createPluginContext() {
	const emitted: { type: "asset"; fileName?: string; source?: string | Uint8Array }[] = [];
	const watched: string[] = [];
	const warnings: string[] = [];

	return {
		emitted,
		watched,
		warnings,
		context: {
			emitFile(file: (typeof emitted)[number]) {
				emitted.push(file);
				return file.fileName;
			},
			addWatchFile(file: string) {
				watched.push(file);
			},
			warn(message: string) {
				warnings.push(message);
			},
			// Rollup's this.error throws, stopping the build
			error(message: string): never {
				throw new Error(message);
			},
		} as any,
		/** The emitted asset with this file name, as text */
		asset(fileName: string): string | undefined {
			const file = emitted.find((f) => f.fileName === fileName);
			if (!file) return undefined;
			return typeof file.source === "string" ? file.source : new TextDecoder().decode(file.source);
		},
	};
}
