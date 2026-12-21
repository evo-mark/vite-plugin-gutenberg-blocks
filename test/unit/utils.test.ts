import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { extractFilenameWithoutExtension, generateFileHash, generatePhpAssetFile } from "../../src/utils";

describe("generateFileHash", () => {
	it("returns the md5 hex digest of the contents", () => {
		expect(generateFileHash("hello")).toBe(createHash("md5").update("hello").digest("hex"));
	});

	it("changes when the contents change", () => {
		expect(generateFileHash("a")).not.toBe(generateFileHash("b"));
	});
});

describe("generatePhpAssetFile", () => {
	it("writes the dependencies and version as a PHP array", () => {
		expect(generatePhpAssetFile(["wp-blocks", "react"], "abc123")).toBe(
			'<?php return ["dependencies" => ["wp-blocks","react"], "version" => "abc123"];',
		);
	});

	it("accepts a Set of dependencies", () => {
		expect(generatePhpAssetFile(new Set(["wp-i18n"]), "v1")).toBe(
			'<?php return ["dependencies" => ["wp-i18n"], "version" => "v1"];',
		);
	});

	it("defaults to no dependencies and an empty version", () => {
		expect(generatePhpAssetFile()).toBe('<?php return ["dependencies" => [], "version" => ""];');
	});
});

describe("extractFilenameWithoutExtension", () => {
	it("strips the extension from a file name", () => {
		expect(extractFilenameWithoutExtension("view.js")).toBe("view");
	});

	it("keeps the folders", () => {
		expect(extractFilenameWithoutExtension("frontend/script.js")).toBe("frontend/script");
	});
});
