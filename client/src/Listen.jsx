import { useEffect, useRef, useState } from "react";

// An explicit click reads the current line. From then on, only new live balls
// are eligible. A delayed AI edit must never cause a second announcement.
export default function Listen({ ball, live }) {
  const [enabled, setEnabled] = useState(false);
  const [failed, setFailed] = useState(false);
  const last = useRef(null);
  const current = useRef(null);
  const speech = window.speechSynthesis;

  function cancel() {
    if (!current.current) return;
    current.current = null;
    speech.cancel();
  }

  function stop() {
    setEnabled(false);
    cancel();
  }

  function speak() {
    cancel();
    last.current = ball.seq;
    try {
      const line = new SpeechSynthesisUtterance(ball.commentary);
      line.lang = "en-IN";
      line.rate = 1.12;
      current.current = line;
      line.onend = () => {
        if (current.current === line) current.current = null;
      };
      line.onerror = () => {
        if (current.current !== line) return;
        current.current = null;
        setFailed(true);
        setEnabled(false);
      };
      speech.speak(line);
    } catch {
      current.current = null;
      setFailed(true);
      setEnabled(false);
    }
  }

  useEffect(() => {
    window.addEventListener("krikbuzz:ask-voice", stop);
    return () => {
      window.removeEventListener("krikbuzz:ask-voice", stop);
      cancel();
    };
  }, []);

  useEffect(() => {
    if (!live) stop();
    else if (enabled && ball?.commentary && ball.seq > last.current) speak();
  }, [live, enabled, ball?.seq]);

  if (!speech || !window.SpeechSynthesisUtterance) return null;
  return <>
    <button type="button" aria-pressed={enabled} disabled={!live || !ball?.commentary}
      onClick={() => {
        if (enabled) return stop();
        if (speech.speaking) return setFailed(true);
        setFailed(false);
        setEnabled(true);
        speak();
      }}>{enabled ? "Stop audio" : "Listen"}</button>
    {failed && <small role="status">Audio unavailable or busy. Commentary continues in text.</small>}
  </>;
}
