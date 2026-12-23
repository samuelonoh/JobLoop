"use client";

import { useEffect, useRef, useState } from "react";
import { Icon } from "@/app/_ui";
import { analyseDelivery, category, clockState, fmtSecs } from "@/lib/interview";

// One question, answered out loud, against a clock.
//
// The page this replaced showed all seven questions at once in textareas you
// could edit indefinitely. That is a writing exercise. A real interview gives
// you a question you have not seen, no second draft, and about ninety seconds
// before the room stops listening — so this hides the next question, runs a
// clock, and takes speech by default.
//
// Speech recognition is a browser feature, not a service: nothing is uploaded
// and no key is needed. It is missing in some browsers, so typing stays as a
// first-class path rather than a fallback apology.

type Q = { q: string; category: string; a: string; seconds: number; feedback: string; tip: string; score: number };

// The vendor-prefixed shape, which TypeScript does not know about.
type SpeechCtor = new () => {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  start(): void;
  stop(): void;
  onresult: ((e: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
};

function speechCtor(): SpeechCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { SpeechRecognition?: SpeechCtor; webkitSpeechRecognition?: SpeechCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export function Runner({
  interviewId, questions, index, action,
}: {
  interviewId: string;
  questions: Q[];
  index: number;
  action: (formData: FormData) => void | Promise<void>;
}) {
  const q = questions[index];
  const cat = category(q.category);

  const [mode, setMode] = useState<"idle" | "recording" | "review">(q.a ? "review" : "idle");
  const [text, setText] = useState(q.a);
  const [secs, setSecs] = useState(q.seconds);
  const [listening, setListening] = useState(false);
  const [speechError, setSpeechError] = useState("");

  const recRef = useRef<InstanceType<SpeechCtor> | null>(null);
  const finalRef = useRef("");
  const startedAt = useRef(0);
  const tick = useRef<ReturnType<typeof setInterval> | null>(null);

  // Whether this browser can transcribe. It cannot be read during render:
  // the server has no `window`, so the server markup said "Start the clock"
  // while the client said "Start answering" and React threw out the tree.
  // `null` means not yet known, and both sides render that identically.
  const [supported, setSupported] = useState<boolean | null>(null);
  useEffect(() => { setSupported(Boolean(speechCtor())); }, []);

  // The clock runs off wall time, not the tick count — a backgrounded tab
  // throttles timers, and a stopwatch that loses time makes pace a lie.
  useEffect(() => {
    if (mode !== "recording") return;
    startedAt.current = Date.now() - secs * 1000;
    tick.current = setInterval(() => setSecs((Date.now() - startedAt.current) / 1000), 200);
    return () => { if (tick.current) clearInterval(tick.current); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode]);

  const startSpeech = () => {
    const Ctor = speechCtor();
    if (!Ctor) return;
    const rec = new Ctor();
    rec.continuous = true;
    rec.interimResults = true;
    rec.lang = navigator.language || "en-US";
    rec.onresult = (e) => {
      let interim = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        const said = r[0]?.transcript ?? "";
        if (r.isFinal) finalRef.current += said + " ";
        else interim += said;
      }
      setText((finalRef.current + interim).replace(/\s+/g, " ").trimStart());
    };
    rec.onerror = (e) => {
      setSpeechError(
        e.error === "not-allowed"
          ? "Microphone blocked. Allow it in the address bar, or type your answer instead."
          : e.error === "no-speech" ? "" : `Speech recognition stopped (${e.error}). You can type instead.`,
      );
      setListening(false);
    };
    // Chrome ends the session on its own after a pause; restart while the
    // clock is still running so a thinking pause does not end the answer.
    rec.onend = () => { if (recRef.current === rec) { try { rec.start(); } catch { setListening(false); } } };
    recRef.current = rec;
    finalRef.current = text ? text + " " : "";
    try { rec.start(); setListening(true); setSpeechError(""); } catch { setListening(false); }
  };

  const stopSpeech = () => {
    const rec = recRef.current;
    recRef.current = null;      // stops onend from restarting it
    try { rec?.stop(); } catch { /* already stopped */ }
    setListening(false);
  };

  const begin = () => { setMode("recording"); setSecs(0); if (supported) startSpeech(); };
  const finish = () => { stopSpeech(); if (tick.current) clearInterval(tick.current); setMode("review"); };
  const redo = () => { setText(""); finalRef.current = ""; setSecs(0); setMode("recording"); if (supported) startSpeech(); };

  useEffect(() => stopSpeech, []);   // never leave a mic open

  const live = analyseDelivery(text, Math.round(secs), q.category);
  const [lo, hi] = cat.seconds;
  const clock = clockState(secs, q.category);

  return (
    <div className={`runner${listening ? " is-live" : ""}`}>
      <div className="runner-head">
        <span className={`pill ${cat.tone}`}>{cat.l}</span>
        <span className="runner-count">Question {index + 1} of {questions.length}</span>
        <div className={`runner-clock is-${clock.state}`}>
          <div className="runner-clock-top">
            <b>{fmtSecs(Math.round(secs))}</b>
            <i>{clock.state === "over" ? "over — wrap it up" : clock.state === "good" ? "good length" : `aim ${fmtSecs(lo)}–${fmtSecs(hi)}`}</i>
          </div>
          {/* The band, drawn: under, in, past. Easier to read at a glance
              mid-answer than a number you have to compare in your head. */}
          <div className="runner-band" role="presentation">
            <span className="runner-band-fill" style={{ width: `${clock.pct}%` }} />
            <span className="runner-band-mark" style={{ left: `${Math.round((lo / hi) * 100)}%` }} />
          </div>
        </div>
      </div>

      <h2 className="runner-q">{q.q}</h2>
      <p className="runner-hint">{cat.hint}</p>

      {mode === "idle" && (
        <div className="runner-start">
          <button type="button" className="btn btn-lg" onClick={begin}>
            <Icon.chat size={18} />{supported === false ? "Start the clock" : "Start answering"}
          </button>
          <p className="hint">
            {supported === false
              ? "This browser has no speech recognition, so type your answer. The clock still runs: say it out loud as you type."
              : "Answer out loud — your browser transcribes it. Nothing is uploaded, and you can type instead."}
          </p>
        </div>
      )}

      {mode !== "idle" && (
        <>
          <div className="runner-live">
            {mode === "recording" && (
              <span className={`runner-dot${listening ? " on" : ""}`}>
                {listening ? "Listening" : supported === false ? "Clock running" : "Mic off — typing"}
              </span>
            )}
            <textarea
              className="textarea runner-text"
              value={text}
              onChange={(e) => setText(e.target.value)}
              rows={7}
              placeholder={listening ? "Speak — your words appear here…" : "Type your answer…"}
            />
            {speechError && <p className="runner-err">{speechError}</p>}
          </div>

          {/* Delivery, as it happens. Free, so there is no reason to wait. */}
          {text.trim() && (
            <div className="runner-meter">
              <span><b>{live.words}</b> words</span>
              {live.pace > 0 && <span className={live.pace > 180 || live.pace < 105 ? "off" : ""}><b>{live.pace}</b> wpm</span>}
              <span className={live.fillerCount > 0 ? "off" : ""}><b>{live.fillerCount}</b> fillers</span>
              {q.category === "behavioural" && (
                <span className="runner-star">
                  {(["situation", "task", "action", "result"] as const).map((k) => (
                    <i key={k} className={live.star[k] ? "on" : ""} title={k}>{k[0].toUpperCase()}</i>
                  ))}
                </span>
              )}
            </div>
          )}

          <div className="runner-acts">
            {mode === "recording" ? (
              <>
                <button type="button" className="btn" onClick={finish}>Done answering</button>
                {supported === true && (
                  <button type="button" className="btn btn-sm btn-ghost" onClick={listening ? stopSpeech : startSpeech}>
                    {listening ? "Pause mic" : "Resume mic"}
                  </button>
                )}
              </>
            ) : (
              <>
                <form action={action} className="inline-form">
                  <input type="hidden" name="id" value={interviewId} />
                  <input type="hidden" name="index" value={index} />
                  <input type="hidden" name="answer" value={text} />
                  <input type="hidden" name="seconds" value={Math.round(secs)} />
                  <button type="submit" className="btn" disabled={!text.trim()}>
                    <Icon.bolt size={15} />Get feedback
                  </button>
                </form>
                <button type="button" className="btn btn-sm btn-ghost" onClick={redo}>Answer again</button>
              </>
            )}
          </div>

          {/* What we can say without asking a model anything. */}
          {mode === "review" && live.notes.length > 0 && (
            <div className="runner-notes">
              <h4>On delivery</h4>
              <ul>{live.notes.map((n) => <li key={n}>{n}</li>)}</ul>
              <p className="hint">Measured from your transcript and the clock — no AI involved. Feedback on what you actually said is the button above.</p>
            </div>
          )}
        </>
      )}
    </div>
  );
}
