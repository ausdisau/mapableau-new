"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { createBrowserTtsProvider } from "@/lib/connect/speech/browser-tts-provider";
import type { ConnectSessionSnapshot } from "@/lib/connect/session-service";

type ChatMessage = {
  id: string;
  senderId: string;
  body: string;
  viaAac: boolean;
  createdAt: string;
};

type AccessToken = {
  token: string;
  expiresAt: string;
  provider: "livekit" | "mock";
  identity: string;
  roomName: string;
  joinUrl: string;
};

export function ConnectConsultationRoom({
  sessionId,
  initialSession,
  aacPhrases,
  repairPrompts,
  simulateReconnect,
}: {
  sessionId: string;
  initialSession: ConnectSessionSnapshot;
  aacPhrases: readonly string[];
  repairPrompts: readonly string[];
  simulateReconnect: boolean;
}) {
  const [session, setSession] = useState(initialSession);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [token, setToken] = useState<AccessToken | null>(null);
  const [cameraOn, setCameraOn] = useState(!initialSession.lowBandwidth);
  const [micOn, setMicOn] = useState(!initialSession.lowBandwidth);
  const [hideSelf, setHideSelf] = useState(false);
  const [statusMessage, setStatusMessage] = useState("Consultation room loaded.");
  const [error, setError] = useState<string | null>(null);
  const [assistHints, setAssistHints] = useState<string[]>([]);
  const [secondsIdle, setSecondsIdle] = useState(0);
  const [showReconnect, setShowReconnect] = useState(simulateReconnect);
  const [turnSeconds, setTurnSeconds] = useState(session.turnTakingSeconds);
  const [responseSeconds, setResponseSeconds] = useState(
    session.responseTimeSeconds,
  );
  const lastActivityRef = useRef(Date.now());
  const tts = useMemo(() => createBrowserTtsProvider(), []);

  const refreshMessages = useCallback(async () => {
    const res = await fetch(`/api/connect/sessions/${sessionId}/messages`);
    const data = (await res.json()) as { messages?: ChatMessage[] };
    if (res.ok && data.messages) setMessages(data.messages);
  }, [sessionId]);

  const mintToken = useCallback(async () => {
    const res = await fetch(`/api/connect/sessions/${sessionId}/token`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
    });
    const data = (await res.json()) as { token?: AccessToken; error?: string };
    if (!res.ok || !data.token) {
      throw new Error(data.error ?? "Could not issue access token");
    }
    setToken(data.token);
    setStatusMessage(
      `Access token issued (${data.token.provider}). Expires ${new Date(data.token.expiresAt).toLocaleTimeString("en-AU")}.`,
    );
    return data.token;
  }, [sessionId]);

  useEffect(() => {
    void mintToken().catch((e: unknown) => {
      setError(e instanceof Error ? e.message : "Token failed");
    });
    void refreshMessages();
  }, [mintToken, refreshMessages]);

  useEffect(() => {
    const tick = window.setInterval(() => {
      setSecondsIdle(Math.floor((Date.now() - lastActivityRef.current) / 1000));
    }, 1000);
    return () => window.clearInterval(tick);
  }, []);

  useEffect(() => {
    if (secondsIdle < 5) return;
    void (async () => {
      const res = await fetch(`/api/connect/sessions/${sessionId}/assist`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ secondsSinceLastResponse: secondsIdle }),
      });
      const data = (await res.json()) as {
        proposals?: Array<{ message: string }>;
      };
      if (res.ok && data.proposals) {
        setAssistHints(data.proposals.map((p) => p.message));
      }
    })();
  }, [secondsIdle, sessionId]);

  function markActivity() {
    lastActivityRef.current = Date.now();
    setSecondsIdle(0);
    setAssistHints([]);
  }

  async function sendMessage(body: string, viaAac = false) {
    setError(null);
    const res = await fetch(`/api/connect/sessions/${sessionId}/messages`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ body, viaAac }),
    });
    const data = (await res.json()) as { error?: string };
    if (!res.ok) {
      setError(data.error ?? "Send failed");
      return;
    }
    markActivity();
    setDraft("");
    await refreshMessages();
    setStatusMessage(viaAac ? "AAC phrase sent." : "Message sent.");
  }

  async function speakText(text: string) {
    try {
      if (!tts.isSupported()) {
        setStatusMessage("Browser text-to-speech is not available on this device.");
        return;
      }
      await tts.speak({ text, lang: "en-AU" });
      markActivity();
      setStatusMessage("Spoke message with on-device text-to-speech.");
    } catch {
      setError("Text-to-speech failed");
    }
  }

  async function saveTurnTaking() {
    const res = await fetch(`/api/connect/sessions/${sessionId}/turn-taking`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        turnTakingSeconds: turnSeconds,
        responseTimeSeconds: responseSeconds,
      }),
    });
    const data = (await res.json()) as {
      session?: ConnectSessionSnapshot;
      error?: string;
    };
    if (!res.ok) {
      setError(data.error ?? "Could not update turn-taking");
      return;
    }
    if (data.session) setSession(data.session);
    setStatusMessage("Turn-taking timers updated.");
  }

  async function reconnect() {
    setError(null);
    try {
      const stored = sessionStorage.getItem(`connect-reconnect:${sessionId}`);
      if (!stored) {
        await mintToken();
      } else {
        const res = await fetch(
          `/api/connect/sessions/${sessionId}/reconnect`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ reconnectToken: stored }),
          },
        );
        const data = (await res.json()) as {
          token?: AccessToken;
          error?: string;
        };
        if (!res.ok || !data.token) {
          throw new Error(data.error ?? "Reconnect failed");
        }
        setToken(data.token);
      }
      setShowReconnect(false);
      setStatusMessage("Reconnected successfully.");
      markActivity();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Reconnect failed");
    }
  }

  async function terminate() {
    await fetch(`/api/connect/sessions/${sessionId}/terminate`, {
      method: "POST",
    });
    setStatusMessage("Session terminated.");
    window.location.href = "/connect/sandbox";
  }

  const activeRepair =
    assistHints[0] ??
    (secondsIdle >= responseSeconds
      ? repairPrompts[0]
      : secondsIdle >= turnSeconds
        ? "It may help to pause for a response."
        : null);

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-6 px-4 py-8">
      <header className="space-y-2">
        <p className="text-sm font-medium text-teal-900">
          MapAble Connect Conferencing · {session.policyKind} policy
        </p>
        <h1 className="text-2xl font-semibold text-neutral-900">
          Consultation room
        </h1>
        <p className="text-sm text-neutral-700">
          Media provider: {token?.provider ?? session.provider}. Recording, AI
          transcription, and external AI processing are disabled.
        </p>
      </header>

      <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {statusMessage}
      </div>

      {error ? (
        <p className="rounded border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-900" role="alert">
          {error}
        </p>
      ) : null}

      {showReconnect ? (
        <div
          className="rounded-lg border border-amber-400 bg-amber-50 p-4"
          role="alert"
        >
          <h2 className="text-base font-semibold text-amber-950">
            Connection interrupted
          </h2>
          <p className="mt-1 text-sm text-amber-950">
            You can reconnect without losing this synthetic session. Use the
            button below — keyboard accessible.
          </p>
          <button
            type="button"
            className="mt-3 min-h-11 rounded bg-amber-900 px-4 py-2 text-sm font-medium text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-700 focus-visible:ring-offset-2"
            onClick={() => void reconnect()}
          >
            Reconnect accessibly
          </button>
        </div>
      ) : null}

      <section
        aria-labelledby="av-heading"
        className="grid gap-4 md:grid-cols-2"
      >
        <h2 id="av-heading" className="sr-only">
          Video and audio
        </h2>
        {!hideSelf ? (
          <div className="flex min-h-48 flex-col justify-between rounded-lg border border-neutral-300 bg-neutral-900 p-4 text-white">
            <p className="text-sm font-medium">You</p>
            <p className="text-sm text-neutral-200">
              {session.lowBandwidth || token?.provider === "mock"
                ? "Mock / text-first mode — no live video track."
                : cameraOn
                  ? "Camera on (LiveKit media plane when configured)."
                  : "Camera off."}
            </p>
            <p className="text-xs text-neutral-300">
              Mic: {micOn ? "on" : "off"}
            </p>
          </div>
        ) : (
          <div className="flex min-h-48 items-center justify-center rounded-lg border border-dashed border-neutral-400 bg-neutral-100 p-4 text-sm">
            Self-view hidden
          </div>
        )}
        <div className="flex min-h-48 flex-col justify-between rounded-lg border border-neutral-300 bg-neutral-800 p-4 text-white">
          <p className="text-sm font-medium">Other participant</p>
          <ul className="text-sm text-neutral-200">
            {session.participants
              .filter((p) => p.identityVisible)
              .map((p) => (
                <li key={`${p.userId}-${p.role}`}>
                  {p.displayName} ({p.role.replaceAll("_", " ")})
                </li>
              ))}
          </ul>
        </div>
      </section>

      <div className="flex flex-wrap gap-2" role="group" aria-label="Privacy controls">
        <button
          type="button"
          className="min-h-11 rounded border border-neutral-300 px-3 py-2 text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-600"
          aria-pressed={cameraOn}
          onClick={() => setCameraOn((v) => !v)}
        >
          Camera {cameraOn ? "on" : "off"}
        </button>
        <button
          type="button"
          className="min-h-11 rounded border border-neutral-300 px-3 py-2 text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-600"
          aria-pressed={micOn}
          onClick={() => setMicOn((v) => !v)}
        >
          Microphone {micOn ? "on" : "off"}
        </button>
        <button
          type="button"
          className="min-h-11 rounded border border-neutral-300 px-3 py-2 text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-600"
          aria-pressed={hideSelf}
          onClick={() => setHideSelf((v) => !v)}
        >
          {hideSelf ? "Show self-view" : "Hide self-view"}
        </button>
        <button
          type="button"
          className="min-h-11 rounded border border-neutral-300 px-3 py-2 text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-600"
          onClick={() => {
            setShowReconnect(true);
            setStatusMessage("Simulated connection drop.");
          }}
        >
          Simulate disconnect
        </button>
      </div>

      <section
        aria-labelledby="turn-heading"
        className="rounded-lg border border-neutral-200 bg-white p-4"
      >
        <h2 id="turn-heading" className="text-base font-semibold">
          Turn-taking and response time
        </h2>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <label className="block text-sm">
            Turn prompt (seconds)
            <input
              type="number"
              min={30}
              max={600}
              className="mt-1 min-h-11 w-full rounded border border-neutral-300 px-3"
              value={turnSeconds}
              onChange={(e) => setTurnSeconds(Number(e.target.value))}
            />
          </label>
          <label className="block text-sm">
            Extended response (seconds)
            <input
              type="number"
              min={30}
              max={900}
              className="mt-1 min-h-11 w-full rounded border border-neutral-300 px-3"
              value={responseSeconds}
              onChange={(e) => setResponseSeconds(Number(e.target.value))}
            />
          </label>
        </div>
        <button
          type="button"
          className="mt-3 min-h-11 rounded bg-teal-800 px-4 py-2 text-sm font-medium text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 focus-visible:ring-offset-2"
          onClick={() => void saveTurnTaking()}
        >
          Save timers
        </button>
        {activeRepair ? (
          <p
            className="mt-3 rounded border border-teal-200 bg-teal-50 px-3 py-2 text-sm text-teal-950"
            role="status"
            aria-live="polite"
          >
            Communication repair: {activeRepair}
          </p>
        ) : null}
        {assistHints.length > 1 ? (
          <ul className="mt-2 list-disc pl-5 text-sm text-neutral-700">
            {assistHints.slice(1).map((hint) => (
              <li key={hint}>{hint}</li>
            ))}
          </ul>
        ) : null}
      </section>

      <section
        aria-labelledby="aac-heading"
        className="rounded-lg border border-neutral-200 bg-neutral-50 p-4"
      >
        <h2 id="aac-heading" className="text-base font-semibold">
          AAC quick phrases
        </h2>
        <div className="mt-3 flex flex-wrap gap-2">
          {aacPhrases.map((phrase) => (
            <button
              key={phrase}
              type="button"
              className="min-h-11 rounded border border-teal-800 bg-white px-3 py-2 text-sm text-teal-950 hover:bg-teal-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-600"
              onClick={() => void sendMessage(phrase, true)}
            >
              {phrase}
            </button>
          ))}
        </div>
      </section>

      <section
        aria-labelledby="chat-heading"
        className="rounded-lg border border-neutral-200 bg-white p-4"
      >
        <h2 id="chat-heading" className="text-base font-semibold">
          Text channel
        </h2>
        <ul
          className="mt-3 max-h-64 space-y-2 overflow-y-auto rounded border border-neutral-100 bg-neutral-50 p-3"
          aria-live="polite"
        >
          {messages.length === 0 ? (
            <li className="text-sm text-neutral-600">No messages yet.</li>
          ) : (
            messages.map((m) => (
              <li key={m.id} className="text-sm">
                <span className="font-medium">
                  {m.viaAac ? "AAC" : "Text"}:
                </span>{" "}
                {m.body}
                <button
                  type="button"
                  className="ml-2 underline focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-600"
                  onClick={() => void speakText(m.body)}
                >
                  Speak
                </button>
              </li>
            ))
          )}
        </ul>
        <form
          className="mt-3 flex flex-col gap-2 sm:flex-row"
          onSubmit={(e) => {
            e.preventDefault();
            if (draft.trim()) void sendMessage(draft.trim());
          }}
        >
          <label className="sr-only" htmlFor="connect-chat-input">
            Type a message
          </label>
          <input
            id="connect-chat-input"
            className="min-h-11 flex-1 rounded border border-neutral-300 px-3"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="Type a message"
          />
          <button
            type="submit"
            className="min-h-11 rounded bg-neutral-900 px-4 py-2 text-sm font-medium text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-neutral-700 focus-visible:ring-offset-2"
          >
            Send
          </button>
          <button
            type="button"
            className="min-h-11 rounded border border-neutral-300 px-4 py-2 text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-600"
            onClick={() => {
              if (draft.trim()) void speakText(draft.trim());
            }}
          >
            Speak draft
          </button>
        </form>
      </section>

      <div className="flex flex-wrap gap-3">
        <button
          type="button"
          className="min-h-11 rounded border border-red-700 px-4 py-2 text-sm font-medium text-red-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-red-600 focus-visible:ring-offset-2"
          onClick={() => void terminate()}
        >
          End session
        </button>
        <Link
          href={`/connect/sandbox/${sessionId}/waiting`}
          className="inline-flex min-h-11 items-center rounded border border-neutral-300 px-4 py-2 text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-600"
        >
          Back to waiting room
        </Link>
      </div>
    </div>
  );
}
