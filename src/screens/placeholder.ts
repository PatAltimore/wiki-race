export function renderPlaceholder(root: HTMLElement, title: string, note: string): void {
  root.innerHTML = `
    <main class="screen">
      <h1></h1>
      <p class="note"></p>
      <a class="btn" href="#/">Back</a>
    </main>
  `;
  root.querySelector("h1")!.textContent = title;
  root.querySelector(".note")!.textContent = note;
}
