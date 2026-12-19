"use client";

/**
 * Ordin's voice assistant: hands-free reading and navigation.
 *
 * An officer working a case has their hands on paper. This reads the state of the
 * screen aloud and takes a small, fixed set of spoken commands. Four rules shape it,
 * and each one is a constraint from CLAUDE.md rather than a preference:
 *
 * **1. It never speaks an identifying value.** A room is not a private channel. It says
 * "complainant name — flagged, one character differs from this case", never the name.
 * Counts, field names, flags and states only. The same reasoning as invariant 12: the
 * screen may show it to the person entitled to see it; the air may not.
 *
 * **2. It cannot commit or redact.** Those two actions write evidence — an attestation
 * under someone's name, and the destruction of content. A misheard word must never do
 * either. Voice navigates, reads and opens the redaction *preview*; a hand presses the
 * button. Stated on the panel, not buried here.
 *
 * **3. The grammar is a fixed list, matched deterministically.** No model, no
 * interpretation, no free-form intent. An unmatched phrase is refused and the list is
 * offered. Nothing the assistant hears — and nothing in a document — can become an
 * instruction (invariant 6).
 *
 * **4. Speech output is on-device; speech input is not, and it says so.** The browser's
 * `speechSynthesis` uses the operating system's voices and makes no network call, so
 * reading aloud is safe on the air-gapped deployment. `SpeechRecognition`, in the
 * browsers that have it, streams audio to the vendor's servers — which would break
 * invariant 11. Listening is therefore **off by default**, behind a switch that says
 * plainly what turning it on does. The honest provider name is on the panel:
 * `BrowserSpeechRecognition`, maturity mvp, production adapter an on-device recogniser.
 *
 * **The reader's language, in a voice of that language** (ADR 0045). A briefing is a
 * `Text`. A reader who chose Hindi or Marathi alone hears the Hindi or Marathi text in an
 * on-device `hi-IN` / `mr-IN` voice; a reader of English, or of English with a regional
 * language beneath it, hears English. If the device has no voice for the reader's
 * language, the English text is read in the English voice and the panel says so in the
 * reader's language: regional text in a non-matching voice is mispronounced into
 * something an officer could mishear, and a network voice would send the text off the
 * machine (invariant 11). A plain string is English and is read in English.
 */
import { useCallback, useEffect, useRef, useState } from "react";

import { IconAlert, IconCheck, IconEye, IconMic, IconX } from "./icons";
import { isRegionalOnly, pick, regional, type Language, type Text } from "../lib/i18n";
import { useTr } from "../lib/trClient";

export type VoiceCommand = {
  /** What to say. Matched case-insensitively against the normalised transcript. */
  phrase: string;
  /** Other ways people say the same thing. */
  aliases?: string[];
  /** Where it goes, if anywhere. */
  href?: string;
  /** What it reads out, if anything. */
  say?: Spoken;
  /** Silences whatever is being read. */
  cancel?: boolean;
  label: string;
};

/**
 * What is read aloud: English, Hindi and Marathi side by side, or a plain string, which
 * is English and is read in English to everyone.
 */
export type Spoken = string | Text;

/** `lang` is the reader's language; it decides which text of a `Spoken` is read. */
type Props = { briefing: Spoken; commands: VoiceCommand[]; lang?: Language };

type Speech = "en" | "hi" | "mr";

/** The text in a language, if it was written in that language. Never Hindi for Marathi. */
function textIn(spoken: Spoken, speech: Speech): string | null {
  if (typeof spoken === "string") return speech === "en" ? spoken : null;
  if (speech === "en") return spoken.en;
  return (speech === "mr" ? spoken.mr : spoken.hi) ?? null;
}

/** The installed voice for a language, if any. Some systems report `mr_IN`, not `mr-IN`. */
function voiceFor(all: SpeechSynthesisVoice[], speech: Speech): SpeechSynthesisVoice | null {
  // On-device voices only (invariant 11): Chrome also lists network voices ("Google हिन्दी")
  // that send the text to a speech service. With no local voice, the caller reads nothing.
  const voices = all.filter((v) => v.localService);
  const tag = (v: SpeechSynthesisVoice) => v.lang.replace("_", "-").toLowerCase();
  if (speech === "mr") return voices.find((v) => tag(v) === "mr-in") ?? voices.find((v) => tag(v).startsWith("mr")) ?? null;
  if (speech === "hi") return voices.find((v) => tag(v) === "hi-in") ?? voices.find((v) => tag(v).startsWith("hi")) ?? null;
  // Prefer an Indian English voice where the system has one: the content is Indian
  // references and place names, which a default US voice mangles.
  return (
    voices.find((v) => tag(v) === "en-in") ??
    voices.find((v) => tag(v).startsWith("en-gb")) ??
    voices.find((v) => tag(v).startsWith("en")) ??
    null
  );
}

const NO_HINDI_VOICE = {
  en: "No Hindi voice is installed on this device, so this screen is read in English. Windows: Settings › Time & language › Speech › Manage voices.",
  hi: "इस उपकरण पर कोई हिंदी आवाज़ स्थापित नहीं है, इसलिए यह स्क्रीन अंग्रेज़ी में पढ़कर सुनाई जाती है। Windows: Settings › Time & language › Speech › Manage voices.",
  mr: "या उपकरणावर हिंदी आवाज स्थापित केलेला नाही, त्यामुळे ही स्क्रीन इंग्रजीत वाचून दाखवली जाते. Windows: Settings › Time & language › Speech › Manage voices.",
};

const NO_MARATHI_VOICE = {
  en: "No Marathi voice is installed on this device, so this screen is read in English. Windows: Settings › Time & language › Speech › Manage voices.",
  hi: "इस उपकरण पर कोई मराठी आवाज़ स्थापित नहीं है, इसलिए यह स्क्रीन अंग्रेज़ी में पढ़कर सुनाई जाती है। Windows: Settings › Time & language › Speech › Manage voices.",
  mr: "या उपकरणावर मराठी आवाज स्थापित केलेला नाही, त्यामुळे ही स्क्रीन इंग्रजीत वाचून दाखवली जाते. Windows: Settings › Time & language › Speech › Manage voices.",
};

const NO_VOICE_FOR: Record<"hi" | "mr", Text> = { hi: NO_HINDI_VOICE, mr: NO_MARATHI_VOICE };

const NO_ENGLISH_VOICE: Text = {
  en: "No on-device English voice is installed, so nothing was read aloud. Windows: Settings › Time & language › Speech › Manage voices.",
  hi: "इस उपकरण पर कोई अंग्रेज़ी आवाज़ स्थापित नहीं है, इसलिए कुछ भी पढ़कर नहीं सुनाया गया। Windows: Settings › Time & language › Speech › Manage voices.",
  mr: "या उपकरणावर इंग्रजी आवाज स्थापित केलेला नाही, त्यामुळे काहीही वाचून दाखवले नाही. Windows: Settings › Time & language › Speech › Manage voices.",
};

const NOT_A_COMMAND: Text = {
  en: "That is not one of my commands.",
  hi: "यह मेरे आदेशों में से नहीं है।",
  mr: "हा माझ्या आदेशांपैकी नाही.",
};

// Minimal shapes for the Web Speech API, which TypeScript's DOM library does not carry.
type SpeechResult = { transcript: string; confidence: number };
type Recognition = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  onresult: ((event: { results: ArrayLike<ArrayLike<SpeechResult>> }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
};

function recognizer(): Recognition | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition };
  const Ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
  return Ctor ? new Ctor() : null;
}

const normalise = (text: string) =>
  text.toLowerCase().replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();

export default function VoiceAssistant({ briefing, commands, lang = "en" }: Props) {
  const { tx, rich } = useTr();
  // The language the reader hears: Hindi or Marathi for a reader who chose it alone, else English.
  const readerSpeech: Speech = isRegionalOnly(lang) ? regional(lang) ?? "en" : "en";
  const [open, setOpen] = useState(false);
  const [listening, setListening] = useState(false);
  const [heard, setHeard] = useState("");
  const [status, setStatus] = useState<{ tone: "ok" | "warn" | "off"; text: string }>({
    tone: "off",
    text: tx("Idle"),
  });
  const [canListen, setCanListen] = useState(false);
  const [canSpeak, setCanSpeak] = useState(false);
  const engine = useRef<Recognition | null>(null);
  const wanted = useRef(false);

  useEffect(() => {
    setCanSpeak(typeof window !== "undefined" && "speechSynthesis" in window);
    setCanListen(recognizer() !== null);
  }, []);

  // Voices load asynchronously; `getVoices()` is empty on first call in most browsers
  // and fills in later, announced by `voiceschanged`.
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  useEffect(() => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    const load = () => setVoices(window.speechSynthesis.getVoices());
    load();
    window.speechSynthesis.addEventListener("voiceschanged", load);
    return () => window.speechSynthesis.removeEventListener("voiceschanged", load);
  }, []);

  const say = useCallback(
    (spoken: Spoken) => {
      if (typeof window === "undefined" || !("speechSynthesis" in window)) {
        setStatus({ tone: "warn", text: tx("This browser cannot speak.") });
        return;
      }
      // The reader's language, in an on-device voice of that language; failing either,
      // the English text in the English voice, and the panel says why. Regional text is
      // never handed to a voice of another language.
      let text = textIn(spoken, readerSpeech);
      let speech: Speech = readerSpeech;
      let voice = voiceFor(voices, speech);
      let notice: string | null = null;
      if (speech !== "en" && (text === null || !voice)) {
        // A plain string is English by design and needs no apology; a missing voice does.
        if (!voice) notice = pick(NO_VOICE_FOR[speech], lang, " / ");
        text = textIn(spoken, "en");
        speech = "en";
        voice = voiceFor(voices, "en");
      }
      window.speechSynthesis.cancel();
      if (!voice) {
        // No on-device voice at all: read nothing rather than let the browser fall back to
        // its default, which may be a network voice (invariant 11).
        setStatus({ tone: "warn", text: voices.length ? pick(NO_ENGLISH_VOICE, lang, " / ") : tx("This browser has no installed voices. Windows: Settings › Time & language › Speech.") });
        return;
      }
      const utterance = new SpeechSynthesisUtterance(text ?? "");
      utterance.rate = 1.02;
      utterance.voice = voice;
      utterance.lang = voice.lang;

      // **Report what actually happened.** A voice assistant that silently says nothing
      // is worse than one that admits it cannot: some embedded browsers expose
      // `speechSynthesis` and ship no voices at all, and without this the panel would
      // sit there looking as though it had spoken.
      let started = false;
      utterance.onstart = () => {
        started = true;
        setStatus({ tone: notice ? "warn" : "ok", text: notice ?? tx("Speaking") });
      };
      // The notice outlives the reading: it is why the reader heard English.
      utterance.onend = () => setStatus(notice ? { tone: "warn", text: notice } : { tone: "off", text: tx("Idle") });
      utterance.onerror = () =>
        setStatus({ tone: "warn", text: tx("No usable speech voice on this device.") });
      window.speechSynthesis.speak(utterance);
      window.setTimeout(() => {
        if (!started) {
          setStatus({
            tone: "warn",
            text: voices.length
              ? tx("The speech engine did not start.")
              : tx("This browser has no installed voices. Windows: Settings › Time & language › Speech."),
          });
        }
      }, 900);
    },
    [voices, lang, readerSpeech],
  );

  const run = useCallback(
    (transcript: string) => {
      const said = normalise(transcript);
      if (!said) return;
      // Longest phrase first, so "show redacted" is never shadowed by "show".
      const ordered = [...commands].sort((a, b) => b.phrase.length - a.phrase.length);
      for (const command of ordered) {
        const forms = [command.phrase, ...(command.aliases ?? [])].map(normalise);
        if (!forms.some((form) => said.includes(form))) continue;
        setStatus({ tone: "ok", text: command.label });
        if (command.cancel && typeof window !== "undefined") {
          window.speechSynthesis.cancel();
          return;
        }
        if (command.say) say(command.say);
        if (command.href) {
          if (!command.say) say(command.label);
          window.location.href = command.href;
        }
        return;
      }
      setStatus({ tone: "warn", text: tx("Not a command: “{0}”", transcript.trim()) });
      say(NOT_A_COMMAND);
    },
    [commands, say],
  );

  const stop = useCallback(() => {
    wanted.current = false;
    engine.current?.stop();
    setListening(false);
    setStatus({ tone: "off", text: tx("Idle") });
  }, []);

  const start = useCallback(() => {
    const machine = recognizer();
    if (!machine) return;
    machine.lang = "en-IN";
    machine.continuous = false;
    machine.interimResults = false;
    machine.maxAlternatives = 1;
    machine.onresult = (event) => {
      const best = event.results[event.results.length - 1]?.[0]?.transcript ?? "";
      setHeard(best);
      run(best);
    };
    machine.onerror = (event) => {
      // `no-speech` is ordinary silence; anything else is worth showing, because the
      // usual cause is exactly the thing the switch warns about — no network.
      if (event.error !== "no-speech" && event.error !== "aborted") {
        setStatus({ tone: "warn", text: `Recogniser: ${event.error}` });
      }
    };
    machine.onend = () => {
      // One utterance per session; restart while the switch is on.
      if (wanted.current) {
        try {
          machine.start();
        } catch {
          /* already starting */
        }
      } else {
        setListening(false);
      }
    };
    engine.current = machine;
    wanted.current = true;
    try {
      machine.start();
      setListening(true);
      setStatus({ tone: "ok", text: tx("Listening") });
    } catch {
      setStatus({ tone: "warn", text: tx("The microphone could not be opened.") });
    }
  }, [run]);

  useEffect(() => () => stop(), [stop]);

  // Alt+V speaks the briefing without opening anything — the hands-free case.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;
      if (event.altKey && event.key.toLowerCase() === "v") {
        event.preventDefault();
        say(briefing);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [briefing, say]);

  return (
    <div className="fixed bottom-5 right-5 z-50 print:hidden">
      {open && (
        <div className="mb-3 w-[23rem] max-w-[calc(100vw-2.5rem)] overflow-hidden rounded-3xl border border-paper-300 bg-white text-ink-900 shadow-page animate-rise">
          <div className="hero-ink flex items-center justify-between px-5 py-4">
            <div aria-hidden className="hero-grid pointer-events-none absolute inset-0" />
            <div className="relative flex items-center gap-3">
              <span className="grid h-10 w-10 place-items-center rounded-2xl bg-gradient-to-br from-accent-400 to-accent-600 text-white shadow-seal">
                <IconMic className="h-5 w-5" />
              </span>
              <div>
                <p className="font-mono text-[0.68rem] font-medium uppercase tracking-eyebrow text-accent-200">
                  {tx("Voice assistant")}
                </p>
                <p className="font-display text-[1.05rem] font-semibold tracking-tight text-white">{tx("Reads and navigates")}</p>
              </div>
            </div>
            <button onClick={() => setOpen(false)} aria-label={tx("Close voice assistant")}
                    className="btn relative px-2 py-1 text-ink-200 hover:bg-white/10 hover:text-white">
              <IconX className="h-4 w-4" />
            </button>
          </div>

          <div className="space-y-3 px-5 py-4">
            <button onClick={() => say(briefing)} disabled={!canSpeak} className="btn-primary w-full">
              <IconEye className="h-4 w-4" />{" "}{tx("Read this screen")}
            </button>
            {canSpeak && voices.length === 0 && (
              <p className="flex gap-2 rounded-xl border border-caution-100 bg-caution-50 px-3 py-2 text-[0.8125rem] leading-snug text-caution-800">
                <IconAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                {tx("No speech voices are installed for this browser, so nothing will be heard. On Windows: Settings › Time & language › Speech › Manage voices.")}
              </p>
            )}
            {canSpeak && voices.length > 0 && readerSpeech !== "en" && !voiceFor(voices, readerSpeech) && (
              <p lang={readerSpeech} className="flex gap-2 rounded-xl border border-caution-100 bg-caution-50 px-3 py-2 text-[0.8125rem] leading-snug text-caution-800">
                <IconAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                {pick(NO_VOICE_FOR[readerSpeech], lang, " / ")}
              </p>
            )}

            <div className="rounded-2xl border border-paper-300 bg-paper-100 px-3.5 py-3">
              <div className="flex items-center justify-between gap-3">
                <span className="text-[0.8125rem] font-semibold text-ink-900">{tx("Listen for commands")}</span>
                <button
                  onClick={() => (listening ? stop() : start())}
                  disabled={!canListen}
                  aria-pressed={listening}
                  className={`rounded-full px-3 py-1 text-[0.75rem] font-semibold transition ${
                    listening ? "bg-danger-500 text-white" : "border border-paper-400 bg-white text-ink-800 hover:border-accent-300 hover:bg-accent-50"
                  } disabled:opacity-40`}
                >
                  {listening ? tx("Stop") : tx("Start")}
                </button>
              </div>
              <p className="mt-2 flex gap-2 text-[0.75rem] leading-snug text-caution-800">
                <IconAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-caution-600" />
                {canListen ? (
                  <span>
                    {rich("{0} the browser's recogniser streams audio to its vendor, which the offline deployment forbids. Reading aloud is on-device and makes no network call.", <span className="font-semibold">{tx("Off by default:")}</span>)}
                  </span>
                ) : (
                  <span>{tx("This browser has no speech recogniser. Reading aloud still works.")}</span>
                )}
              </p>
            </div>

            <div className="flex items-center gap-2 text-[0.75rem]">
              <span className={`dot ${status.tone === "ok" ? "bg-verified-500 animate-pulse-ring" : status.tone === "warn" ? "bg-caution-500" : "bg-ink-300"}`} />
              <span role="status" aria-live="polite" className={status.tone === "warn" ? "text-caution-700" : "text-ink-600"}>{status.text}</span>
              {heard && <span className="ml-auto truncate text-ink-400">{rich("heard: {0}", heard)}</span>}
            </div>

            <div>
              <p className="font-mono text-[0.68rem] font-medium uppercase tracking-[0.12em] text-ink-500">
                {tx("Say")}
              </p>
              <ul className="mt-1.5 space-y-1">
                {commands.map((c) => (
                  <li key={c.phrase} className="flex items-baseline justify-between gap-3 rounded-lg px-1.5 py-0.5 text-[0.8125rem] transition hover:bg-accent-50/60">
                    <button onClick={() => run(c.phrase)} className="text-left font-mono text-accent-700 hover:underline">
                      “{c.phrase}”
                    </button>
                    <span className="truncate text-ink-500">{c.label}</span>
                  </li>
                ))}
              </ul>
            </div>

            <p className="border-t border-paper-300 pt-2.5 text-[0.72rem] leading-snug text-ink-500">
              {rich("It never speaks names, numbers or addresses aloud, and it cannot commit a value or burn a redaction — those write evidence, and a misheard word must not. {0}", <span className="text-ink-400">{tx("BrowserSpeechRecognition · maturity mvp · production adapter: an on-device recogniser.")}</span>)}
            </p>
          </div>
        </div>
      )}

      <button
        onClick={() => setOpen((v) => !v)}
        aria-label={tx("Voice assistant")}
        className={`group relative grid h-14 w-14 place-items-center rounded-full bg-gradient-to-br from-accent-400 via-accent-500 to-accent-700 text-white shadow-seal ring-4 ring-white/80 transition duration-200 hover:-translate-y-0.5 hover:shadow-lift ${
          listening ? "animate-pulse-ring" : ""
        }`}
      >
        <span aria-hidden className="pointer-events-none absolute inset-1 rounded-full bg-gradient-to-b from-white/25 to-transparent" />
        {status.tone === "ok" && !open ? <IconCheck className="relative h-6 w-6" /> : <IconMic className="relative h-6 w-6" />}
      </button>
    </div>
  );
}
