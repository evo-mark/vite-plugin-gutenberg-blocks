import { defineConfig } from "vitest/config";

export default defineConfig({
	test: {
		include: ["test/**/*.test.ts"],
		setupFiles: ["test/setup.ts"],
		// The plugin reads process.cwd() as the block folder, and process.chdir() only works in child processes
		pool: "forks",
		// Full Vite builds of the fixture blocks take a few seconds each
		testTimeout: 30_000,
		restoreMocks: true,
		unstubGlobals: true,
		coverage: {
			provider: "v8",
			include: ["src/**/*.ts"],
			reporter: ["text", "html", "lcov"],
			thresholds: {
				lines: 100,
				functions: 100,
				branches: 100,
				statements: 100,
			},
		},
	},
});
