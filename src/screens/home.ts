import { setSound, soundOn } from "../feedback";

export function renderHome(root: HTMLElement): void {
  root.innerHTML = `
    <main class="screen home">
      <h1>Wiki Race</h1>
      <p class="tagline">Find the picture that belongs to the Wikipedia article. Fast.</p>
      <nav class="menu">
        <a class="btn primary" href="#/play">Play</a>
        <a class="btn" href="#/live">Live race</a>
        <a class="btn" href="#/challenge">Challenge a friend</a>
        <a class="btn" href="#/inbox">Inbox, friends &amp; stats</a>
        <a class="btn ghost" href="#/about">About</a>
        <button class="btn ghost" id="sound" type="button"></button>
      </nav>
    </main>
  `;
  const sound = root.querySelector<HTMLButtonElement>("#sound")!;
  const label = () => (sound.textContent = `Sound & vibration: ${soundOn() ? "on" : "off"}`);
  label();
  sound.addEventListener("click", () => {
    setSound(!soundOn());
    label();
  });
}
