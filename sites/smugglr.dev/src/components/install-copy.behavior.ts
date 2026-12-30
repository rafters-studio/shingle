/**
 * The install section's two behaviors. Copy: an install line holds its command
 * in data-install, and its button puts exactly that on the clipboard and reads
 * Copied for a moment. Platform switch: the command line shows the installer
 * for the visitor's machine, and a button shows the other. Without script the
 * command is still there to select by hand.
 */
const COPIED_MS = 2000;

export function bindInstallCopy(root: ParentNode = document): void {
  for (const line of root.querySelectorAll<HTMLElement>("[data-install]")) {
    if (line.dataset["bound"] === "true") continue;
    line.dataset["bound"] = "true";
    const command = line.dataset["install"];
    const button = line.querySelector<HTMLButtonElement>("button");
    if (!command || !button) continue;
    // Rafters' Button holds its text in a label part.
    const text = button.querySelector<HTMLElement>('[data-part="label"]') ?? button;
    const label = text.textContent ?? "Copy";
    let timer: ReturnType<typeof setTimeout> | undefined;
    button.addEventListener("click", () => {
      // Copied only when the browser took the copy; a refusal leaves the label as Copy.
      navigator.clipboard.writeText(command).then(
        () => {
          text.textContent = "Copied";
          clearTimeout(timer);
          timer = setTimeout(() => {
            text.textContent = label;
          }, COPIED_MS);
        },
        () => {},
      );
    });
  }
}

/** The platform a visitor's machine calls for. */
export function visitorPlatform(): "windows" | "unix" {
  const nav = navigator as Navigator & { userAgentData?: { platform?: string } };
  const platform = (nav.userAgentData?.platform ?? navigator.platform ?? navigator.userAgent ?? "").toLowerCase();
  return platform.includes("win") ? "windows" : "unix";
}

/** The switch buttons: rafters' Button puts its id on the button as `<id>-root`. */
export const SWITCHES = "#unix-switch-root, #windows-switch-root";

/** Shows the visitor's platform, and lets each switch button show the other. */
export function bindPlatformSwitch(root: ParentNode = document): void {
  for (const block of root.querySelectorAll<HTMLElement>("[data-install-platforms]")) {
    const show = (os: string) => {
      for (const el of block.querySelectorAll<HTMLElement>("[data-os]")) el.hidden = el.dataset["os"] !== os;
    };
    show(visitorPlatform());
    for (const button of block.querySelectorAll<HTMLElement>(SWITCHES)) {
      button.addEventListener("click", () => {
        const current = block.querySelector<HTMLElement>("[data-os]:not([hidden])")?.dataset["os"];
        show(current === "windows" ? "unix" : "windows");
        block.querySelector<HTMLElement>("[data-os]:not([hidden]) button")?.focus();
      });
    }
  }
}
