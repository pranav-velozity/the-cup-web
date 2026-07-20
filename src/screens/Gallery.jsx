import { Bar } from "../components.jsx";
import { useNav } from "../store.jsx";
import { getRecent } from "../lib/recent.js";
import GalleryPanel from "../components/GalleryPanel.jsx";

// Standalone gallery screen — thin wrapper around the shared panel.
export default function Gallery() {
  const { back, code: navCode } = useNav();
  const code = navCode || getRecent()[0]?.code || null;

  return (
    <div className="screen">
      <Bar title="Home" onBack={back} />
      <div className="pad">
        <div className="h1">Gallery</div>
        {code
          ? <GalleryPanel code={code} />
          : <p className="sub">Open a tournament first — each tournament has its own gallery.</p>}
      </div>
    </div>
  );
}
