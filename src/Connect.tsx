import { useEffect, useRef, useState } from "react";
import { claudeCommand, codexConfig, mcpAddress } from "./space.ts";

/** What an AI tool needs to draw in this space: the address and the token to paste in its settings, or what Claude Code and Codex take in one paste. */
export function Connect({ token, dark, onClose }: { token: string; dark: boolean; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [copied, setCopied] = useState("");

  useEffect(() => {
    dialog.current!.showModal();
    // The editor listens to the whole keyboard: without this filter, Delete would erase the selected object.
    const onKey = (event: KeyboardEvent) => event.stopPropagation();
    addEventListener("keydown", onKey, true);
    addEventListener("keyup", onKey, true);
    return () => {
      removeEventListener("keydown", onKey, true);
      removeEventListener("keyup", onKey, true);
    };
  }, []);

  // The token stays hidden: it must not show in a screenshot or a video call.
  const rows = [
    { name: "Address", shown: mcpAddress(), text: mcpAddress() },
    { name: "Bearer token", shown: "••••••••••••", text: token },
    { name: "Claude Code", shown: "Command to paste in a terminal", text: claudeCommand(token) },
    { name: "Codex", shown: "Lines to add at the end of ~/.codex/config.toml", text: codexConfig(token) },
  ];
  return (
    <dialog ref={dialog} className={dark ? "connect dark" : "connect"} aria-labelledby="connect-title" onClose={onClose}>
      <h2 id="connect-title">Connect an AI</h2>
      <p>In a tool that supports MCP over HTTP, paste the address and the token. Claude Code and Codex each have their own line.</p>
      <dl>
        {rows.map(({ name, shown, text }) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd>{shown}</dd>
            <button type="button" aria-label={`Copy: ${name}`} onClick={() => navigator.clipboard.writeText(text).then(() => setCopied(name))}>
              {copied === name ? "Copied" : "Copy"}
            </button>
          </div>
        ))}
      </dl>
      <p role="status">{copied && copied !== "Address" ? "What you copied opens all your scenes. Do not share it, and do not paste it in the address bar." : ""}</p>
      <button type="button" onClick={() => dialog.current!.close()}>Close</button>
    </dialog>
  );
}
