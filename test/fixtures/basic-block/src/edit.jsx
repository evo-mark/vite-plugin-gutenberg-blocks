import { useBlockProps } from "@wordpress/block-editor";
import { __ } from "@wordpress/i18n";
import { useState } from "react";
import { debounce } from "lodash-es";
import { starIcon } from "@wordpress/icons";
import { label } from "./lib/label";
import "./editor-style.scss";
import "./undeclared.css";

export default function Edit() {
	const [count, setCount] = useState(0);
	const onClick = debounce(() => setCount(count + 1), 100);

	return (
		<div {...useBlockProps()} onClick={onClick}>
			{__(label)} {starIcon} {count}
		</div>
	);
}
