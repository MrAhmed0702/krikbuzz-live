import { useEffect, useState } from "react";

export async function request(path, token, body) {
  const response = await fetch(path, {
    method: path.endsWith("/me") ? "GET" : "POST",
    signal: AbortSignal.timeout(10000),
    headers: {
      "Content-Type": "application/json",
      ...(token && { Authorization: "Bearer " + token }),
    },
    body: body && JSON.stringify(body),
  });
  let data;
  try {
    data = await response.json();
  } catch {
    data = null;
  }
  if (!response.ok) {
    const message =
      response.status >= 500
        ? "Server error. Please try again."
        : typeof data?.error === "string"
          ? data.error
          : "Request failed.";
    throw Object.assign(new Error(message), { status: response.status });
  }
  if (!data || typeof data !== "object" || Array.isArray(data))
    throw Object.assign(new Error("Unexpected server response."), { status: response.status });
  return data;
}

export default function Account({ session, setSession, dialog }) {
  const [signup, setSignup] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    const token = sessionStorage.getItem("krikbuzz");
    if (!token) return;
    let active = true;
    request("/api/auth/me", token).then(({ user }) => {
      if (active && sessionStorage.getItem("krikbuzz") === token) setSession({ user, token });
    }).catch(error => {
      if (active && error.status === 401 && sessionStorage.getItem("krikbuzz") === token) sessionStorage.removeItem("krikbuzz");
    });
    return () => { active = false; };
  }, []);

  function clear() {
    setSession(null);
    sessionStorage.removeItem("krikbuzz");
  }

  async function submit(event) {
    event.preventDefault();
    const body = Object.fromEntries(new FormData(event.currentTarget));
    setBusy(true);
    setMessage("");
    try {
      const result = await request(signup ? "/api/auth/signup" : "/api/auth/login", null, body);
      sessionStorage.setItem("krikbuzz", result.token);
      setSession(result);
      dialog.current.close();
    } catch (error) {
      setMessage(error.status ? error.message : "Could not reach the server. Try again.");
    } finally { setBusy(false); }
  }

  async function action(command) {
    const logout = command === "logout";
    setBusy(true);
    setMessage("");
    try {
      const result = await request(logout ? "/api/auth/logout" : "/api/matches/demo/" + command, session.token);
      if (logout) {
        clear();
        dialog.current.close();
      } else if (result.mode) {
        setMessage(result.mode + " · Last delivery #" + result.seq);
      } else setMessage("Recorded delivery #" + result.ball.seq);
    } catch (error) {
      if (error.status === 401) clear();
      setMessage(error.status ? error.message : "Connection lost. Check the feed before retrying.");
    } finally { setBusy(false); }
  }

  return <>
    <button className="primary" onClick={() => {
      setSignup(false);
      setMessage("");
      dialog.current.showModal();
    }}>{session ? (session.user.role === "admin" ? "Admin controls" : "My account") : "Sign in"}</button>
    <dialog ref={dialog} aria-labelledby="dialog-title" onClose={() => {
      dialog.current.querySelector("form")?.reset();
      setMessage("");
      setSignup(false);
    }}>
      <div className="row">
        <h2 id="dialog-title">{session ? "My account" : signup ? "Create fan account" : "Sign in"}</h2>
        <button aria-label="Close" disabled={busy} onClick={() => dialog.current.close()}>×</button>
      </div>
      {session ? <>
        <p className="identity">{session.user.name} · {session.user.role}<br/>{session.user.email}</p>
        {session.user.role === "admin" &&
          <>
            <p>Controls affect everyone watching this demo. Pause to step one ball at a time.</p>
            <div className="filters">
              <button disabled={busy} onClick={() => action("simulation/status")}>Check status</button>
              <button disabled={busy} onClick={() => action("simulation/pause")}>Pause</button>
              <button disabled={busy} onClick={() => action("simulation/start")}>Start / resume</button>
            </div>
            <button className="primary" disabled={busy} onClick={() => action("simulate")}>Simulate one ball</button>
          </>}
        <button disabled={busy} onClick={() => action("logout")}>Sign out</button>
      </> : <form onSubmit={submit}>
        {signup && <label>Name<input name="name" autoComplete="name" maxLength={50} required /></label>}
        <label>Email<input name="email" type="email" autoComplete="email" required /></label>
        <label>Password<input name="password" type="password" autoComplete={signup ? "new-password" : "current-password"}
          minLength={10} maxLength={128} placeholder="10–128 characters" required /></label>
        <button className="primary" disabled={busy}>{busy ? "Please wait…" : signup ? "Create account" : "Sign in"}</button>
        <button type="button" disabled={busy} onClick={() => { setMessage(""); setSignup(!signup); }}>
          {signup ? "Already registered? Sign in" : "Create fan account"}
        </button>
      </form>}
      <p role="status">{message}</p>
    </dialog>
  </>;
}
