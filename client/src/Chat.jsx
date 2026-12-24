import { useEffect, useRef, useState } from "react";

const path = "/api/matches/demo/chat";
const time = new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit" });

function Composer({ token, onSent }) {
  const [text, setText] = useState("");
  const [notice, setNotice] = useState("");
  const [sending, setSending] = useState(false);

  async function send(event) {
    event.preventDefault();
    if (!text.trim() || sending) return;
    setSending(true);
    setNotice("");
    try {
      const res = await fetch(path, {
        method: "POST", signal: AbortSignal.timeout(10000),
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
        body: JSON.stringify({ text }),
      });
      const result = await res.json();
      if (!res.ok) return setNotice(result.error || "Unable to post.");
      onSent(result.message);
      setText("");
    } catch {
      setNotice("Couldn’t confirm delivery. Check chat before retrying.");
    } finally { setSending(false); }
  }

  return <form onSubmit={send}>
    <div className="row">
      <input aria-label="Chat message" placeholder="Share a match reaction…" value={text}
        maxLength={280} required readOnly={sending} onChange={e => setText(e.target.value)} />
      <button className="primary" disabled={sending || !text.trim()}>{sending ? "Sending…" : "Send"}</button>
    </div>
    <div className="row note"><span>5 messages per 10 seconds</span><span>{text.length}/280</span></div>
    <p className="chat-warning" role="status">{notice}</p>
  </form>;
}

export default function Chat({ session }) {
  const [messages, setMessages] = useState([]);
  const [status, setStatus] = useState("Connecting");
  const list = useRef(null);
  const follow = useRef(true);

  // HTTP confirmation and socket delivery can arrive in either order.
  function append(message) {
    setMessages(rows => rows.some(row => row.id === message.id) ? rows :
      [...rows, message].sort((a,b) => a.id - b.id).slice(-50));
  }

  useEffect(() => {
    let stopped = false, socket, timer, tries = 0;
    function connect() {
      const url = new URL("/ws/chat?matchId=demo", location.href);
      url.protocol = location.protocol === "https:" ? "wss:" : "ws:";
      socket = new WebSocket(url);
      socket.onmessage = ({ data }) => {
        if (stopped) return;
        try {
          const frame = JSON.parse(data);
          if (frame.type === "history") {
            setMessages(frame.messages);
            tries = 0;
            setStatus("Connected");
          } else if (frame.type === "chat") append(frame.message);
        } catch { socket.close(4002, "Invalid chat frame"); }
      };
      socket.onclose = () => {
        if (stopped) return;
        setStatus("Reconnecting");
        timer = setTimeout(connect, Math.min(10000, 500 * 2 ** tries++) * (0.5 + Math.random() / 2));
      };
    }
    connect();
    return () => {
      stopped = true;
      clearTimeout(timer);
      socket?.close();
    };
  }, []);

  useEffect(() => {
    if (follow.current) list.current.scrollTop = list.current.scrollHeight;
  }, [messages]);

  return <section className="panel card chat" aria-labelledby="chat-heading">
    <div className="row">
      <h2 id="chat-heading">Fan chat</h2>
      <span className={status === "Connected" ? "live" : "waiting"}>{status}</span>
    </div>
    <p className="note">Public room · Latest 50 messages · Keep it respectful</p>
    <div ref={list} role="log" aria-label="Fan messages" tabIndex={0}
      onScroll={({ currentTarget: el }) => {
        follow.current = el.scrollHeight - el.clientHeight - el.scrollTop < 32;
      }}>
      {!messages.length && <p>{status === "Connected" ? "Be the first to comment on the match." : "Waiting for chat…"}</p>}
      {messages.map(m => <article key={m.id}>
        <div className="row"><bdi>{m.author}</bdi><small>{time.format(m.timestamp)}</small></div>
        <p dir="auto">{m.text}</p>
      </article>)}
    </div>
    {session?.user.role === "fan"
      ? <Composer key={session.user.id} token={session.token} onSent={m => { follow.current = true; append(m); }} />
      : <p className="note">Sign in as a fan to send messages.</p>}
  </section>;
}
