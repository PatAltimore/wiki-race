import { isFirebaseConfigured } from "../firebase/config";
import { listMine } from "../challenges/store";
import { friendSummaries, toGames, type FriendSummary } from "../challenges/stats";
import { tabsHtml } from "./nav";

function shell(root: HTMLElement, body: string): void {
  root.innerHTML = `<main class="screen inbox friends">${tabsHtml("friends")}${body}<a class="btn ghost" href="#/">Home</a></main>`;
}

export function streakText(f: Pick<FriendSummary, "streak">): string {
  return f.streak >= 2 ? `🔥 ${f.streak} wins in a row` : "";
}

export async function renderFriends(root: HTMLElement): Promise<void> {
  if (!isFirebaseConfigured()) {
    shell(root, `<p class="note">Challenges aren't set up yet.</p>`);
    return;
  }
  shell(root, `<p class="note">Loading…</p>`);
  try {
    const { challenges, uid } = await listMine();
    if (!root.querySelector(".friends")) return; // navigated away
    const friends = friendSummaries(toGames(challenges, uid));
    shell(root, `<div id="list"></div>`);
    const list = root.querySelector("#list")!;
    if (!friends.length) {
      list.innerHTML = `<p class="note">No friends yet. Finish a challenge and they'll appear here.</p>
        <a class="btn primary" href="#/challenge">Challenge a friend</a>`;
      return;
    }
    const ul = document.createElement("ul");
    ul.className = "inbox-list";
    for (const f of friends) {
      const li = document.createElement("li");
      li.className = "friend";
      const name = document.createElement("strong");
      name.textContent = f.nickname;
      const rec = document.createElement("span");
      rec.className = "record";
      rec.textContent = `${f.wins}–${f.losses}${f.ties ? `–${f.ties}` : ""}`;
      const sub = document.createElement("div");
      sub.className = "sub";
      sub.textContent = [
        `${f.played} ${f.played === 1 ? "match" : "matches"}`,
        streakText(f),
        f.bestStreak >= 2 ? `best run ${f.bestStreak}` : "",
        `last ${new Date(f.lastAt).toLocaleDateString()}`,
      ]
        .filter(Boolean)
        .join(" · ");
      const head = document.createElement("div");
      head.className = "row";
      head.append(name, rec);
      li.append(head, sub);
      ul.append(li);
    }
    const note = document.createElement("p");
    note.className = "note";
    note.textContent =
      "Record is your wins–losses–ties. A friend is identified by their device, so someone playing from a new browser shows up as a new friend.";
    list.append(ul, note);
    const go = document.createElement("a");
    go.className = "btn primary";
    go.href = "#/challenge";
    go.textContent = "Send a new challenge";
    list.append(go);
  } catch (e) {
    shell(root, `<p class="note"></p>`);
    root.querySelector(".note")!.textContent = e instanceof Error ? e.message : String(e);
  }
}
