/**
 * Keywords count as code only together with the syntax around them. On their own
 * they are ordinary words: "let me know", "export the report", "the function works".
 */
const codePatterns = [
  /```|<script|=>/,
  /\bfunction\b\s*\*?\s*\w*\s*\(/,
  /\b(const|let|var)\s+([\w$]+\s*(:[^=]+)?=|[{[])/,
  /\bclass\s+\w+[^{]*\{/,
  /\bimport\s*(["'(]|[\w$*{][^"']*\sfrom\s+["'])/,
  /\bexport\s+([{*]|(default\s+)?(async\s+)?(function|class|const|let|var|interface|enum)\s+[\w$]+\s*[({=<])/,
];

export function looksLikeCode(message: string): boolean {
  return codePatterns.some((pattern) => pattern.test(message));
}
