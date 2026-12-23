import { drawCard, shareText, type ShareData } from "../share";

/** A "Share result" button that shares a card image where possible, else text/download. */
export function renderShareButton(slot: HTMLElement, data: ShareData): void {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "btn";
  btn.textContent = "Share result";
  slot.replaceChildren(btn);

  btn.addEventListener("click", async () => {
    const text = shareText(data);
    const blob = await new Promise<Blob | null>((res) => drawCard(data).toBlob(res, "image/png"));
    const file = blob ? new File([blob], "wiki-race-result.png", { type: "image/png" }) : null;
    try {
      if (file && navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], text });
        return;
      }
      if (typeof navigator.share === "function") {
        await navigator.share({ text });
        return;
      }
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") return; // user cancelled
    }
    // Desktop fallback: copy the text and offer the image as a download.
    try {
      await navigator.clipboard.writeText(text);
      btn.textContent = "Copied result text";
    } catch {
      btn.textContent = "Share result";
    }
    if (blob) {
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = "wiki-race-result.png";
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    }
  });
}
