import { describe, expect, it } from "vitest";
import { globalHandles, load, resolveId, toGlobal } from "../../src/globals";

const PREFIX = "\0wp-global:";

describe("toGlobal", () => {
	it("returns the window global for a static external", () => {
		expect(toGlobal("react")).toBe("window.React");
		expect(toGlobal("lodash-es")).toBe("window.lodash");
	});

	it("returns the wp global for a @wordpress package WordPress provides", () => {
		expect(toGlobal("@wordpress/block-editor")).toBe("window.wp.blockEditor");
	});

	it("returns null for imports that should be bundled", () => {
		expect(toGlobal("@wordpress/icons")).toBeNull();
		expect(toGlobal("./edit")).toBeNull();
		expect(toGlobal("classnames")).toBeNull();
	});
});

describe("resolveId", () => {
	it("points WordPress-provided imports at a virtual module", () => {
		expect(resolveId("@wordpress/blocks")).toBe(PREFIX + "@wordpress/blocks");
		expect(resolveId("react/jsx-runtime")).toBe(PREFIX + "react/jsx-runtime");
	});

	it("leaves other imports to Vite", () => {
		expect(resolveId("@wordpress/icons")).toBeNull();
		expect(resolveId("./save")).toBeNull();
	});
});

describe("load", () => {
	it("re-exports the window global from a virtual module", () => {
		expect(load(PREFIX + "@wordpress/api-fetch")).toBe("module.exports = window.wp.apiFetch;");
		expect(load(PREFIX + "jquery")).toBe("module.exports = window.jQuery;");
	});

	it("ignores modules that aren't virtual", () => {
		expect(load("/src/index.jsx")).toBeNull();
	});
});

describe("globalHandles", () => {
	it("lists the script handle of every virtual module in the bundle's chunks", () => {
		const bundle = {
			"index.js": {
				type: "chunk",
				moduleIds: [PREFIX + "@wordpress/blocks", "/src/index.jsx", PREFIX + "react/jsx-runtime"],
			},
			"style.css": { type: "asset", source: "" },
		} as any;

		expect(globalHandles(bundle)).toEqual(["wp-blocks", "react-jsx-runtime"]);
	});

	it("returns nothing for a bundle without virtual modules", () => {
		expect(globalHandles({})).toEqual([]);
	});
});
