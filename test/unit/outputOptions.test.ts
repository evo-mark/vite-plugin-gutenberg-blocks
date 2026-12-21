import { describe, expect, it } from "vitest";
import { external, handles, toHandle, toWpGlobal, wordpressMatch } from "../../src/outputOptions";

describe("wordpressMatch", () => {
	it.each(["@wordpress/blocks", "@wordpress/block-editor", "@wordpress/api-fetch", "@wordpress/data/store"])(
		"matches %s, which WordPress provides",
		(id) => {
			expect(wordpressMatch.test(id)).toBe(true);
		},
	);

	it.each(["@wordpress/icons", "@wordpress/interface", "react", "lodash-es", "wordpress/blocks", "my-@wordpress/blocks"])(
		"does not match %s",
		(id) => {
			expect(wordpressMatch.test(id)).toBe(false);
		},
	);
});

describe("external and handles", () => {
	it("give every static external a WordPress script handle", () => {
		expect(Object.keys(handles).sort()).toEqual(Object.keys(external).sort());
	});

	it("map both lodash builds to WordPress's lodash", () => {
		expect(external["lodash-es"]).toBe("window.lodash");
		expect(handles["lodash-es"]).toBe("lodash");
	});

	it("map the JSX runtime to WordPress's react-jsx-runtime script", () => {
		expect(external["react/jsx-runtime"]).toBe("window.ReactJSXRuntime");
		expect(handles["react/jsx-runtime"]).toBe("react-jsx-runtime");
	});
});

describe("toWpGlobal", () => {
	it.each([
		["@wordpress/blocks", "wp.blocks"],
		["@wordpress/block-editor", "wp.blockEditor"],
		["@wordpress/api-fetch", "wp.apiFetch"],
		["@wordpress/dom-ready", "wp.domReady"],
		["@wordpress/edit-post/store", "wp.editPost.store"],
	])("converts %s to %s", (id, global) => {
		expect(toWpGlobal(id)).toBe(global);
	});
});

describe("toHandle", () => {
	it.each([
		["react", "react"],
		["react-dom", "react-dom"],
		["react/jsx-runtime", "react-jsx-runtime"],
		["lodash-es", "lodash"],
		["jquery", "jquery"],
		["moment", "moment"],
		["@wordpress/block-editor", "wp-block-editor"],
		["@wordpress/api-fetch", "wp-api-fetch"],
		["custom-handle", "custom-handle"],
	])("converts %s to %s", (id, handle) => {
		expect(toHandle(id)).toBe(handle);
	});
});
