import type {
  SpeechSynthesisProvider,
  SpeechSynthesisRequest,
} from "@/lib/platform/speech/speech-contracts";

/**
 * Participant-authored text-to-speech via the browser Speech Synthesis API.
 * No cloud TTS and no external AI processing.
 */
export function createBrowserTtsProvider(): SpeechSynthesisProvider {
  return {
    name: "browser-speech-synthesis",

    isSupported() {
      return (
        typeof window !== "undefined" &&
        typeof window.speechSynthesis !== "undefined" &&
        typeof SpeechSynthesisUtterance !== "undefined"
      );
    },

    async speak(request: SpeechSynthesisRequest) {
      if (!this.isSupported()) {
        throw new Error("Browser text-to-speech is not supported on this device");
      }
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(request.text);
      if (request.rate !== undefined) utterance.rate = request.rate;
      if (request.pitch !== undefined) utterance.pitch = request.pitch;
      if (request.lang) utterance.lang = request.lang;
      else utterance.lang = "en-AU";
      await new Promise<void>((resolve, reject) => {
        utterance.onend = () => resolve();
        utterance.onerror = () =>
          reject(new Error("Browser text-to-speech failed"));
        window.speechSynthesis.speak(utterance);
      });
    },

    cancel() {
      if (typeof window !== "undefined" && window.speechSynthesis) {
        window.speechSynthesis.cancel();
      }
    },
  };
}
