import "@fontsource/orbitron/500.css";
import "@fontsource/orbitron/800.css";
import "@fontsource/share-tech-mono/400.css";
import "@fontsource/barlow-condensed/500.css";
import "@fontsource/barlow-condensed/700.css";
import { render } from "preact";
import "@fontsource/vt323/400.css";
import "@fontsource/ibm-plex-mono/400.css";
import "@fontsource/ibm-plex-mono/600.css";
import "@fontsource/silkscreen/400.css";
import "@fontsource/pixelify-sans/400.css";
import "@fontsource/pixelify-sans/600.css";
import "./styles.css";
import "./tarz-fonts";
import "./tarz.css";
import "./dj.css";
import { App } from "./app";

render(<App />, document.getElementById("app")!);
