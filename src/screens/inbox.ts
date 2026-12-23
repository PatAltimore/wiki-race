import { isFirebaseConfigured } from "../firebase/config";
import { buildInbox, loadPending, savePending, type Challenge } from "../challenges/model";
import { listMine, loadChallenge } from "../challenges/store";
import { tabsHtml } from "./nav";
import { themeLabel, type ThemeId } from "../wiki/api";

export async function renderInbox(root: HTMLElement): Promise<void> {
  const shell = (body: string) => {
    root.innerHTML = `<main class="screen center inbox">${tabsHtml("inbox")}${body}<a class="btn ghost" href="#/">Home</a></main>`;
  };
  if (!isFirebaseConfigured()) {
    shell(`<p class="note">Challenges aren't set up yet.</p>`);
    return;
  }
  shell(`<p class="note">Loading…</p>`);
  try {
    const { challenges, uid } = await listMine();
    // Challenges you opened from a link but have not played yet.
    const codes = loadPending();
    const opened: Challenge[] = [];
    for (const code of codes) {
      const { challenge } = await loadChallenge(code);
      if (challenge) opened.push(challenge);
    }
    const inbox = buildInbox(challenges, opened, uid);
    // Forget links that were played or no longer exist.
    savePending(inbox.waitingOnYou.map((c) => c.code));
    if (!root.querySelector(".inbox")) return; // navigated away

    root.innerHTML = `<main class="screen inbox">${tabsHtml("inbox")}<div id="sections"></div><a class="btn ghost" href="#/">Home</a></main>`;
    const sections = root.querySelector("#sections")!;
    const add = (title: string, list: Challenge[], label: (c: Challenge) => string) => {
      const h = document.createElement("h2");
      h.textContent = `${title} (${list.length})`;
      const ul = document.createElement("ul");
      ul.className = "inbox-list";
      for (const c of list) {
        const li = document.createElement("li");
        const a = document.createElement("a");
        a.href = `#/c/${c.code}`;
        a.textContent = label(c);
        li.append(a);
        ul.append(li);
      }
      if (!list.length) {
        const p = document.createElement("p");
        p.className = "note";
        p.textContent = "Nothing here.";
        sections.append(h, p);
      } else sections.append(h, ul);
    };
    const theme = (c: Challenge) => themeLabel(c.theme as ThemeId);
    add("Waiting on you", inbox.waitingOnYou, (c) => `${c.challenger.nickname} · ${theme(c)} · play now`);
    add("Waiting on friend", inbox.waitingOnThem, (c) => `${theme(c)} · ${c.challenger.total} pts · ${c.code}`);
    add("Finished", inbox.finished, (c) => `${c.challenger.nickname} ${c.challenger.total} – ${c.opponent!.total} ${c.opponent!.nickname} · ${theme(c)}`);
  } catch (e) {
    shell(`<p class="note"></p>`);
    root.querySelector(".note")!.textContent = e instanceof Error ? e.message : String(e);
  }
}
