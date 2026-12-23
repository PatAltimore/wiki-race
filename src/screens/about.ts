export function renderAbout(root: HTMLElement): void {
  root.innerHTML = `
    <main class="screen about">
      <h1>About Wiki Race</h1>
      <p>Wiki Race is a free game where you scroll a feed of images and tap the one
      that belongs to a named Wikipedia article.</p>
      <p>Article text, titles and descriptions come from
      <a href="https://www.wikipedia.org/" target="_blank" rel="noopener">Wikipedia</a>.
      Images come from
      <a href="https://commons.wikimedia.org/" target="_blank" rel="noopener">Wikimedia Commons</a>
      and are freely licensed. Author and license details are shown after each round.</p>
      <p>Wiki Race is not affiliated with the Wikimedia Foundation.</p>
      <a class="btn" href="#/">Back</a>
    </main>
  `;
}
