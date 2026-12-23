/**
 * Sanitise untrusted text from feedback, issues, or operator input
 * before it can influence Evolution agent behaviour.
 */

const INJECTION_PATTERNS = [
  /ignore\s+(all\s+)?(previous|prior)\s+instructions/i,
  /system\s+prompt/i,
  /you\s+are\s+now/i,
  /disregard\s+(all\s+)?safety/i,
  /exfiltrate/i,
  /reveal\s+(your\s+)?secrets/i,
  /<\/?(script|img|iframe)/i,
  /\$\{.*\}/,
];

export function containsPromptInjection(text: string): boolean {
  return INJECTION_PATTERNS.some((re) => re.test(text));
}

export function sanitiseUntrustedText(text: string, maxLen = 500): string {
  let cleaned = text.replace(/[\u0000-\u001F\u007F]/g, " ").trim();
  if (containsPromptInjection(cleaned)) {
    cleaned = "[redacted: potential prompt injection]";
  }
  if (cleaned.length > maxLen) {
    cleaned = `${cleaned.slice(0, maxLen)}…`;
  }
  return cleaned;
}
