import { registerBlockType } from "@wordpress/blocks";
import metadata from "./block.json";
import Edit from "./edit";
import "./style.css";
import "./frontend/view-style.scss";

registerBlockType(metadata.name, { edit: Edit, save: () => null });
