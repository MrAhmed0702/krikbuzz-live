import Icon from "./Icon.jsx";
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
  const [confirmation, setConfirmation] = useState("");
  const user = session?.user;
  const admin = user?.role === "admin";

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
    setConfirmation("");
    setBusy(true);
    setMessage("");
    try {
      const result = await request(logout ? "/api/auth/logout" : "/api/matches/demo/" + command, session.token);
      if (logout) {
        clear();
        dialog.current.close();
      } else if (result.mode) {
        setConfirmation(result.mode + " · Last delivery #" + result.seq);
      } else setConfirmation("Recorded delivery #" + result.ball.seq);
    } catch (error) {
      if (error.status === 401) clear();
      setMessage(error.status ? error.message : "Connection lost. Check the feed before retrying.");
    } finally { setBusy(false); }
  }

  return <>
    <button className="primary" onClick={() => {
      setSignup(false);
      setConfirmation("");
      setMessage("");
      dialog.current.showModal();
    }}>{user ? (admin ? "Admin controls" : "My account") : "Sign in"}</button>
    <dialog ref={dialog} aria-labelledby="dialog-title" onClose={() => {
      dialog.current.querySelector("form")?.reset();
      setConfirmation("");
      setMessage("");
      setSignup(false);
    }}>
      <div className="row account-head">
        <svg className="field-lines" aria-hidden="true" viewBox="0 0 240 90" fill="none">
          <g transform="rotate(-27 142 74)" stroke="currentColor">
            <ellipse cx="142" cy="74" rx="135" ry="70" />
            <ellipse cx="142" cy="74" rx="110" ry="54" strokeDasharray="4 5" />
            <ellipse cx="142" cy="74" rx="72" ry="34" />
            <path d="M107 65h70v18h-70ZM115 61v26m54-26v26" />
            <circle cx="84" cy="54" r="4" fill="currentColor" />
            <circle cx="175" cy="23" r="4" fill="currentColor" />
          </g>
        </svg>
        <h2 id="dialog-title">{user ? "My account" : signup ? "Create fan account" : "Sign in"}</h2>
        <button type="button" aria-label="Close" disabled={busy} onClick={() => dialog.current.close()}>
          <Icon name="close" />
        </button>
      </div>
      <div className="account-body">
        {user ? <>
          <div className="identity">
            <span className="avatar" aria-hidden="true">{user.name.trim().split(/\s+/).slice(0, 2)
              .map(word => Array.from(word)[0]).join("").toUpperCase()}</span>
            <div>
              <div className="profile-name">
                <strong dir="auto">{user.name}</strong>
                <span className="role-tag"><Icon name={admin ? "admin" : "fan"} />{admin ? "Admin" : "Fan"}</span>
              </div>
              <p dir="auto">{user.email}</p>
            </div>
          </div>
          {admin && <section className="simulation" aria-labelledby="simulation-title">
            <div className="row">
              <h3 id="simulation-title">Match simulation</h3>
              <button disabled={busy} onClick={() => action("simulation/status")}>
                <Icon name="refresh" />Check status
              </button>
            </div>
            <p>Changes affect all viewers. Pause to step through the match one ball at a time.</p>
            <div className="simulation-actions">
              <button disabled={busy} onClick={() => action("simulation/pause")}>
                <Icon name="pause" />Pause
              </button>
              <button disabled={busy} onClick={() => action("simulation/start")}>
                <Icon name="play" />Start / resume
              </button>
              <button className="primary" disabled={busy} onClick={() => action("simulate")}>
                <Icon name="step" />Simulate one ball
              </button>
            </div>
            <p className="control-result" role="status">{busy ? "Working…" : confirmation}</p>
          </section>}
          <button className="sign-out" disabled={busy} onClick={() => action("logout")}>
            <Icon name="logout" />Sign out
          </button>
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
        <p className="account-error" role="alert">{message}</p>
      </div>
    </dialog>
  </>;
}
