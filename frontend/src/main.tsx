import React from "react";
import ReactDOM from "react-dom/client";
import { AuthGate } from "./components/AuthGate";
import "./index.css";
import { installTooltips } from "./tooltips";

// The width a scrollbar takes here (15px from the global scrollbar style in Chrome/Edge/Safari, another width or none
// in other browsers), for the page frame's gutters (--kira-sb in index.css).
const probe = document.createElement("div");
probe.style.cssText = "position:absolute;top:-200px;width:100px;height:100px;overflow-y:scroll;visibility:hidden";
document.body.appendChild(probe);
document.documentElement.style.setProperty("--kira-sb", `${probe.offsetWidth - probe.clientWidth}px`);
probe.remove();

installTooltips();

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <AuthGate />
  </React.StrictMode>
);
