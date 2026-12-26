/**
 * Keywords count as code only together with the syntax around them. On their own
 * they are ordinary words: "let me know", "export the report", "the function works".
 */
const codePatterns = [
  /```|<script|=>/,
  /\bfunction(\s*\*\s*|\s+)[\w$]+(<[^>]*>)?\(/,
  /\bfunction\b\s*\*?\s*[\w$]*\s*(<[^>]*>)?\(.*\)\s*(:[^{]*)?\{/,
  /\b(const|let|var)\s+([\w$]+\s*(:[^=]+)?=|[{[])/,
  /\bclass\s+\w+[^{]*\{/,
  /\bimport\(\s*["'`]|\bawait\s+import\(|^import\s*["'][^"'\s]+["'];?$|\bimport\s*["'][^"'\s]+["']\s*;/,
  /\bimport\s*(type\s+)?([\w$]+|([\w$]+\s*,\s*)?(\{[^}]*\}|\*\s*as\s+[\w$]+))\s*from\s*["']/,
  /\bexport\s+([{*]|(default\s+)?(interface|enum)\s+[\w$]+[^{=(<]*[{<])/,
];

export function looksLikeCode(message: string): boolean {
  return codePatterns.some((pattern) => pattern.test(message));
}
