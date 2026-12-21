import { registerBlockType } from "@wordpress/blocks";

registerBlockType("test/minimal-block", { edit: () => <p>Minimal</p>, save: () => null });
