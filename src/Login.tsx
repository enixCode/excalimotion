import { type FormEvent, useState } from "react";

/** Le mot de passe de l'app. Il est demandé une fois par navigateur, puis tous les 30 jours. */
export function Login() {
  const [problem, setProblem] = useState("");

  async function open(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const password = new FormData(event.currentTarget).get("password");
    const response = await fetch("/api/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ password }) }).catch(() => undefined);
    if (response?.ok) location.reload();
    else if (response?.status === 401) setProblem(await response.text());
    else setProblem(response?.status === 429 ? "Trop d'essais. Attends une minute, puis recommence." : "Le serveur ne répond pas. Recommence dans un instant.");
  }

  return (
    <form className="page" onSubmit={open}>
      <label>
        Mot de passe
        <input name="password" type="password" autoComplete="current-password" autoFocus required />
      </label>
      <button>Ouvrir</button>
      {problem && (
        <p role="alert" className="notice">
          {problem}
        </p>
      )}
    </form>
  );
}
