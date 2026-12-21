import domReady from "@wordpress/dom-ready";
import apiFetch from "@wordpress/api-fetch";
import { starIcon } from "@wordpress/icons";
import { helper } from "./lib/helper.js";

domReady(() => apiFetch({ path: helper(starIcon) }));
