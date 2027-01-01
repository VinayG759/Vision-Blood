import "@fontsource/barlow/400.css";
import "@fontsource/barlow/600.css";
import "@fontsource/barlow/700.css";
import "@fontsource/barlow-condensed/700.css";
import "./styles.css";
import { lazy, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { Root, type RootProps } from "./landing/Root";
import { site } from "./site";

const openApp = () => import("./app");
const App = lazy(async () => ({ default: (await openApp()).App }));
const Landing = lazy(async () => {
  const [{ Landing }, { askOwnAgent, prepareAgents }] = await Promise.all([import("./landing/Landing"), import("./agents/engine")]);
  void openApp().catch(() => {}); // ready before the press, and without the city: that loads when it is shown
  const Page: RootProps["landing"] = ({ onStart }) => {
    useEffect(() => { void prepareAgents(); }, []);
    return <Landing onStart={onStart} say={(words) => askOwnAgent(words)} />;
  };
  return { default: Page };
});

createRoot(document.getElementById("root")!).render(<Root site={site} landing={Landing} app={App} />);
