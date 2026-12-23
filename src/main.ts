import "./style.css";
import { startRouter } from "./router";

startRouter(document.getElementById("app")!);

// Block pinch and double-tap zoom (iOS Safari ignores user-scalable=no).
for (const ev of ["gesturestart", "gesturechange", "gestureend"]) {
  document.addEventListener(ev, (e) => e.preventDefault());
}
document.addEventListener(
  "touchmove",
  (e) => {
    if (e.touches.length > 1) e.preventDefault();
  },
  { passive: false },
);
