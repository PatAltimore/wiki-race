import { setSound, soundOn } from "../feedback";

export function renderHome(root: HTMLElement): void {
  root.innerHTML = `
    <main class="screen home">
      <h1 class="bounce-title" aria-label="Wiki Race"></h1>
      <div class="welcome">
        Welcome to <b>Wiki Race</b>, the free image game that anyone can play.
        <small>Find the picture that belongs to the Wikipedia article. Fast.</small>
      </div>
      <section class="mp-box">
        <h2>Play</h2>
        <div class="mp-body">
          <a class="btn primary" href="#/play">Scroll style<small>Scroll the feed and find the picture. Fastest wins.</small></a>
          <a class="btn primary" href="#/play-grid">Grid style<small>One screen of photos. Each miss costs 25%.</small></a>
          <a class="btn primary" href="#/live">Live race</a>
        </div>
      </section>
      <section class="mp-box blue">
        <h2>With friends</h2>
        <div class="mp-body">
          <a class="btn" href="#/challenge">Challenge a friend</a>
          <a class="btn" href="#/inbox">Inbox, friends &amp; stats</a>
        </div>
      </section>
      <section class="mp-box gray">
        <h2>More</h2>
        <div class="mp-body">
          <a class="btn" href="#/about">About</a>
          <button class="btn" id="sound" type="button"></button>
        </div>
      </section>
      <p class="footer">Text and images come from Wikipedia and Wikimedia Commons. Not affiliated with the Wikimedia Foundation.</p>
    </main>
  `;
  const title = root.querySelector<HTMLElement>(".bounce-title")!;
  [..."Wiki Race"].forEach((ch, i) => {
    const s = document.createElement("span");
    s.textContent = ch === " " ? "\u00a0" : ch;
    s.setAttribute("aria-hidden", "true");
    s.style.setProperty("--i", String(i));
    title.append(s);
  });
  const sound = root.querySelector<HTMLButtonElement>("#sound")!;
  const label = () => (sound.textContent = `Sound & vibration: ${soundOn() ? "on" : "off"}`);
  label();
  sound.addEventListener("click", () => {
    setSound(!soundOn());
    label();
  });
}
