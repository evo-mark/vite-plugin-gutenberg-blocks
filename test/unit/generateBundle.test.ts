import { describe, expect, it } from "vitest";
import { generateBundle } from "../../src/generateBundle";
import { generateFileHash } from "../../src/utils";
import { createPluginContext } from "../helpers";

const PREFIX = "\0wp-global:";

const parseAsset = (source: string) => {
	const match = source.match(/^<\?php return \["dependencies" => (\[.*\]), "version" => "(.*)"\];$/);
	return { dependencies: JSON.parse(match![1]), version: match![2] };
};

describe("generateBundle", () => {
	it("emits index.asset.php with the bundle's WordPress dependencies and a content hash", () => {
		const { context, asset } = createPluginContext();
		const bundle = {
			"index.js": {
				type: "chunk",
				code: "console.log('block');",
				imports: ["@wordpress/blocks", "react"],
				moduleIds: [PREFIX + "@wordpress/i18n", "/src/index.jsx", PREFIX + "@wordpress/blocks"],
			},
			"style.css": { type: "asset", source: ".a{}" },
		} as any;

		generateBundle.call(context, {}, bundle, ["custom-script"]);

		expect(parseAsset(asset("index.asset.php")!)).toEqual({
			// Duplicates between imports and virtual modules are listed once
			dependencies: ["wp-blocks", "react", "wp-i18n", "custom-script"],
			version: generateFileHash("console.log('block');"),
		});
	});

	it("emits an empty asset file for a bundle without code", () => {
		const { context, asset } = createPluginContext();

		generateBundle.call(context, {}, { "style.css": { type: "asset", source: ".a{}" } } as any, []);

		expect(parseAsset(asset("index.asset.php")!)).toEqual({ dependencies: [], version: "" });
	});
});
