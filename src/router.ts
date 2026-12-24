import { renderHome } from "./screens/home";
import { renderAbout } from "./screens/about";
import { renderChallengeOpen, renderChallengeStart } from "./screens/challenge";
import { leaveLive, renderLiveHome, renderLiveRoom } from "./screens/live";
import { renderInbox } from "./screens/inbox";
import { renderFriends } from "./screens/friends";
import { renderStats } from "./screens/stats";
import { renderPlay } from "./screens/play";
import { renderPlayGrid } from "./screens/grid";
import { renderPlaceholder } from "./screens/placeholder";

// Hash routes: #/ , #/play , #/about , #/c/CODE
export function startRouter(root: HTMLElement): void {
  const render = () => {
    const path = location.hash.replace(/^#/, "") || "/";
    leaveLive();
    root.replaceChildren();
    if (path === "/") return renderHome(root);
    if (path === "/about") return renderAbout(root);
    if (path === "/play") return renderPlay(root);
    if (path === "/play-grid") return renderPlayGrid(root);
    if (path === "/live") return renderLiveHome(root);
    const live = path.match(/^\/live\/([A-Za-z0-9]+)(\?create=1)?$/);
    if (live) return renderLiveRoom(root, live[1], !!live[2]);
    if (path === "/friends") return void renderFriends(root);
    if (path === "/stats") return void renderStats(root);
    if (path === "/inbox") return void renderInbox(root);
    if (path === "/challenge") return renderChallengeStart(root);
    const m = path.match(/^\/c\/([A-Za-z0-9]+)$/);
    if (m) return void renderChallengeOpen(root, m[1]);
    renderPlaceholder(root, "Not found", "That page does not exist.");
  };
  window.addEventListener("hashchange", render);
  render();
}
