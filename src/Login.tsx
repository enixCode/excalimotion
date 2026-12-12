import { type FormEvent, useState } from "react";

/** The password of the app. It is asked once per browser, then every 30 days. */
export function Login() {
  const [problem, setProblem] = useState("");

  async function open(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const password = new FormData(event.currentTarget).get("password");
    const response = await fetch("/api/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ password }) }).catch(() => undefined);
    if (response?.ok) location.reload();
    else if (response?.status === 401) setProblem(await response.text());
    else setProblem(response?.status === 429 ? "Too many tries. Wait one minute, then try again." : "The server does not respond. Try again in a moment.");
  }

  return (
    <form className="page" onSubmit={open}>
      <label>
        Password
        <input name="password" type="password" autoComplete="current-password" autoFocus required />
      </label>
      <button>Open</button>
      {problem && (
        <p role="alert" className="notice">
          {problem}
        </p>
      )}
    </form>
  );
}
