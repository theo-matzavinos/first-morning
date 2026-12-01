import { render } from "@solidjs/web";
import "./app/theme.css";
import { App } from "./app/app";

const root = document.getElementById("root");

if (root === null) {
  throw new Error("index.html has no #root element");
}

render(() => <App />, root);
