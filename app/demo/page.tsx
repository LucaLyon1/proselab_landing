"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { createPortal } from "react-dom";
import { trackCTA, trackEvent, trackWhopLead } from "@/lib/analytics";

const CONSTRAINT_PROMPT =
  "Rewrite this passage so that the character's loneliness is conveyed entirely through concrete, physical detail — what the body does, what the senses register, what the world looks like. Remove every abstraction: no 'sense,' no 'feeling,' no naming of emotions. Let the reader feel the isolation only through tangible things.";

const CRAFT_NOTES = {
  voice:
    'Woolf\'s interior voice: "perpetual" suggests something ongoing, inescapable — not a passing mood but a state of being. The word choice bleeds personality.',
  imagery:
    "Concrete anchor: the taxi cabs ground the abstract feeling. We see what she sees. The mundane detail makes the loneliness tangible.",
  structure:
    'Repetition creates rhythm: "out, out, far out" — each word pushes further. The syntax mirrors the feeling of distance, of being cast away.',
  pacing:
    '"Alone." A single word. The sentence stops. The pause lets the weight of isolation land before the next thought.',
} as const;

function CraftTooltip({
  note,
  children,
}: {
  note: string;
  children: React.ReactNode;
}) {
  const [show, setShow] = useState(false);
  const [pos, setPos] = useState({ x: 0, y: 0 });
  const ref = useRef<HTMLSpanElement>(null);

  return (
    <>
      <span
        ref={ref}
        onMouseEnter={() => {
          setShow(true);
          if (ref.current) {
            const rect = ref.current.getBoundingClientRect();
            setPos({ x: rect.left + rect.width / 2, y: rect.top });
          }
        }}
        onMouseLeave={() => setShow(false)}
      >
        {children}
      </span>
      {show &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            className="demo-tooltip"
            style={{
              left: pos.x,
              top: pos.y - 8,
              transform: "translate(-50%, -100%)",
            }}
          >
            <span className="demo-tooltip-text">{note}</span>
            <span className="demo-tooltip-arrow" />
          </div>,
          document.body,
        )}
    </>
  );
}

export default function DemoPage() {
  const [userText, setUserText] = useState("");
  const [modalOpen, setModalOpen] = useState(false);
  const [email, setEmail] = useState("");
  const [status, setStatus] = useState<
    "idle" | "loading" | "success" | "error"
  >("idle");
  const [errorMessage, setErrorMessage] = useState(
    "Something went wrong. Please try again.",
  );
  const writeStartFired = useRef(false);

  const ready = userText.trim().length >= 60;

  const handleTextChange = (value: string) => {
    if (!writeStartFired.current && value.trim().length > 0) {
      writeStartFired.current = true;
      trackEvent("demo_write_start");
    }
    setUserText(value);
  };

  const handleAnalyze = () => {
    if (!ready) return;
    trackEvent("demo_analyze_click", {
      text_length: userText.trim().length,
    });
    setModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim()) return;

    trackEvent("demo_email_submit", {
      text_length: userText.trim().length,
    });

    setStatus("loading");
    void trackWhopLead(email);

    const fail = (message: string, reason: string) => {
      setErrorMessage(message);
      setStatus("error");
      trackEvent("demo_submit_failed", { reason });
    };

    try {
      const res = await fetch("/api/demo", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, text: userText }),
        // Give up before the server's 60 second limit so the visitor sees a
        // message instead of a spinner that never resolves.
        signal: AbortSignal.timeout(55000),
      });

      // A gateway timeout or crash can return a non-JSON body, so parse safely.
      const json = (await res.json().catch(() => null)) as {
        error?: unknown;
      } | null;

      if (!res.ok || !json || json.error) {
        const serverMessage =
          typeof json?.error === "string" && res.status < 500
            ? json.error
            : null;
        if (res.status === 504 || res.status === 502) {
          fail(
            "This is taking longer than expected. Please try again in a moment.",
            "timeout_" + res.status,
          );
        } else {
          fail(
            serverMessage ??
              "Something went wrong sending your scorecard. Please try again.",
            "http_" + res.status,
          );
        }
      } else {
        setStatus("success");
        trackEvent("demo_submit_succeeded");
      }
    } catch (err) {
      const timedOut = err instanceof DOMException && err.name === "TimeoutError";
      fail(
        timedOut
          ? "This is taking longer than expected. Please try again in a moment."
          : "We could not reach the server. Please check your connection and try again.",
        timedOut ? "client_timeout" : "network",
      );
    }
  };

  return (
    <div className="pa-root demo-root">
      <div className="pa-container demo-container">
        <div className="pa-header">
          <h1 className="pa-title">
            Rewrite
            <br />
            <em>Woolf</em>
          </h1>
          <p className="pa-subtitle">
            Study the following passage from Virginia Woolf&apos;s Mrs Dalloway
            (hover the highlights to read annotations), and rewrite under a
            prompted constraint…
          </p>
        </div>

        {/* READ */}
        <section className="demo-section">
          <p className="demo-passage">
            &ldquo;She had a{" "}
            <CraftTooltip note={CRAFT_NOTES.voice}>
              <span className="demo-hl demo-hl-voice">perpetual sense</span>
            </CraftTooltip>
            , as she{" "}
            <CraftTooltip note={CRAFT_NOTES.imagery}>
              <span className="demo-hl demo-hl-imagery">
                watched the taxi cabs
              </span>
            </CraftTooltip>
            , of being{" "}
            <CraftTooltip note={CRAFT_NOTES.structure}>
              <span className="demo-hl demo-hl-structure">
                out, out, far out
              </span>
            </CraftTooltip>{" "}
            to sea and{" "}
            <CraftTooltip note={CRAFT_NOTES.pacing}>
              <span className="demo-hl demo-hl-pacing">alone</span>
            </CraftTooltip>
            …&rdquo;
          </p>

          <div className="demo-legend">
            <span className="demo-legend-item">
              <span className="demo-legend-dot demo-legend-structure" />{" "}
              Structure
            </span>
            <span className="demo-legend-item">
              <span className="demo-legend-dot demo-legend-voice" /> Voice
            </span>
            <span className="demo-legend-item">
              <span className="demo-legend-dot demo-legend-imagery" /> Imagery
            </span>
            <span className="demo-legend-item">
              <span className="demo-legend-dot demo-legend-pacing" /> Pacing
            </span>
          </div>
        </section>

        {/* WRITE */}
        <section className="demo-section">
          <div className="pa-prompt-box demo-prompt-box">
            <div className="pa-prompt-top">
              <span className="pa-prompt-label">Prompt</span>
            </div>
            <p className="pa-prompt-text">{CONSTRAINT_PROMPT}</p>
          </div>

          <textarea
            id="demo-rewrite"
            name="demo-rewrite"
            className="pa-textarea"
            placeholder="Inspired by Woolf's passage, write your own version here…"
            value={userText}
            onChange={(e) => handleTextChange(e.target.value)}
            rows={6}
          />

          <div className="pa-char-row">
            <span className="pa-char-count">{userText.length} characters</span>
            {userText.length > 0 && userText.length < 60 && (
              <span className="pa-char-hint">
                A sentence or two more for a fuller scorecard
              </span>
            )}
          </div>

          <button
            className={`pa-btn-analyze${ready ? "" : " pa-btn-analyze-disabled"}`}
            onClick={handleAnalyze}
          >
            Analyze my rewrite
          </button>

          <p className="pa-footer-note">Free. No account required.</p>
        </section>
      </div>

      <footer className="pa-footer">
        <p className="pa-footer-brought">
          Brought to you by{" "}
          <Link href="/" className="pa-footer-brought-link">
            ProseLab
          </Link>
        </p>
      </footer>

      {/* Email modal */}
      {modalOpen && (
        <div
          className="exit-modal-backdrop"
          onClick={() => setModalOpen(false)}
        >
          <div className="exit-modal" onClick={(e) => e.stopPropagation()}>
            <button
              className="exit-modal-close"
              onClick={() => setModalOpen(false)}
              aria-label="Close"
            >
              ✕ close
            </button>

            {status === "success" ? (
              <div className="exit-modal-success">
                <p className="exit-modal-eyebrow">Sent</p>
                <h2 className="exit-modal-title">Check your inbox.</h2>
                <p className="exit-modal-sub">
                  We&apos;re scoring your rewrite now. Your scorecard will
                  arrive at{" "}
                  <strong>{email}</strong> shortly.
                </p>
                <p className="exit-modal-sub">
                  If you want to save, manage and browse your extracts, create
                  an account by clicking below…
                </p>
                <a
                  href="https://app.proselab.io/signup"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="exit-modal-signup"
                  onClick={() => trackCTA("demo-success", "signup")}
                >
                  Sign up & create an account →
                </a>
              </div>
            ) : (
              <>
                <p className="exit-modal-eyebrow">Almost there</p>
                <h2 className="exit-modal-title">
                  Where should we
                  <br />
                  send your <em>scorecard</em>?
                </h2>
                <p className="exit-modal-sub">
                  We&apos;ll score your rewrite across four craft categories and
                  email you a detailed breakdown.
                </p>
                <form className="exit-modal-form" onSubmit={handleSubmit}>
                  <input
                    id="demo-email"
                    name="email"
                    type="email"
                    required
                    placeholder="your@email.com"
                    className="exit-modal-input"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                  <button
                    type="submit"
                    className="exit-modal-submit"
                    disabled={status === "loading"}
                  >
                    {status === "loading"
                      ? "Sending..."
                      : "Send my scorecard →"}
                  </button>
                </form>
                {status === "error" && (
                  <p className="exit-modal-error" role="alert">
                    {errorMessage}
                  </p>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
