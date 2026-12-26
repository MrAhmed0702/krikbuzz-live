import { useEffect, useRef, useState } from "react";

export default function Voice({ disabled, setQuestion, answer }) {
  const Recognizer = window.SpeechRecognition || window.webkitSpeechRecognition;
  const speech = window.speechSynthesis;
  const current = useRef(null);
  const reading = useRef(null);
  const [listening, setListening] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    setSpeaking(false);
    setListening(false);
    if (disabled) setMessage("");
    return () => {
      const mic = current.current;
      current.current = null;
      mic?.abort();
      if (reading.current) { reading.current = null; speech?.cancel(); }
    };
  }, [disabled, speech, answer]);

  function listen() {
    window.dispatchEvent(new Event("krikbuzz:ask-voice"));
    if (listening) {
      const mic = current.current;
      current.current = null;
      mic?.abort();
      setListening(false);
      setMessage("Stopped.");
      return;
    }
    try {
      const mic = new Recognizer();
      current.current = mic;
      mic.lang = "en-IN";
      mic.continuous = false;
      mic.interimResults = false;
      mic.onresult = event => {
        const text = event.results[0][0].transcript.trim();
        if (current.current !== mic) return;
        setQuestion(text.slice(0, 240));
        setMessage("Review your question, then press Ask.");
      };
      mic.onerror = event => {
        if (current.current !== mic) return;
        setMessage(event.error === "aborted" ? "Stopped." : "Voice unavailable. Type your question instead.");
      };
      mic.onend = () => {
        if (current.current !== mic) return;
        current.current = null;
        setListening(false);
      };
      setMessage("");
      setListening(true);
      mic.start();
    } catch {
      current.current = null;
      setListening(false);
      setMessage("Microphone unavailable. You can still type.");
    }
  }

  function read() {
    window.dispatchEvent(new Event("krikbuzz:ask-voice"));
    if (speaking) {
      reading.current = null;
      speech.cancel();
      setSpeaking(false);
      return;
    }
    try {
      const line = new SpeechSynthesisUtterance(answer);
      line.lang = "en-IN";
      reading.current = line;
      line.onend = line.onerror = event => {
        if (reading.current !== line) return;
        reading.current = null;
        setSpeaking(false);
        if (event.type === "error") setMessage("Audio playback unavailable.");
      };
      setSpeaking(true);
      speech.speak(line);
    } catch { reading.current = null; setSpeaking(false); setMessage("Audio playback unavailable."); }
  }

  if (!Recognizer && !speech) return null;
  return <div className="voice">
    {Recognizer && <button type="button" className="prompt" disabled={disabled || speaking}
      onClick={listen}>{listening ? "Stop listening" : "Voice input"}</button>}
    {speech && answer && <button type="button" className="prompt" disabled={listening}
      onClick={read}>{speaking ? "Stop audio" : "Read answer"}</button>}
    {Recognizer && <small>Your browser may send audio to its speech service. You can also type.</small>}
    <small role="status">{listening ? "Listening…" : message}</small>
  </div>;
}
