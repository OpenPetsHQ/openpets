import React from "react";

type MarkdownBlock =
  | { readonly kind: "heading"; readonly level: 1 | 2 | 3; readonly text: string }
  | { readonly kind: "paragraph"; readonly text: string }
  | { readonly kind: "ul"; readonly items: readonly string[] }
  | { readonly kind: "ol"; readonly items: readonly string[] }
  | { readonly kind: "code"; readonly code: string };

const safeHrefPattern = /^https?:\/\/[^\s<>]+$/i;

function parseMarkdownBlocks(source: string): MarkdownBlock[] {
  const lines = source.replace(/\r\n?/g, "\n").split("\n");
  const blocks: MarkdownBlock[] = [];
  let index = 0;

  while (index < lines.length) {
    const line = lines[index] ?? "";
    const trimmed = line.trim();

    if (!trimmed) {
      index += 1;
      continue;
    }

    if (trimmed.startsWith("```")) {
      const codeLines: string[] = [];
      index += 1;
      while (index < lines.length && !(lines[index] ?? "").trim().startsWith("```")) {
        codeLines.push(lines[index] ?? "");
        index += 1;
      }
      if (index < lines.length) {
        index += 1;
      }
      blocks.push({ kind: "code", code: codeLines.join("\n") });
      continue;
    }

    const headingMatch = /^(#{1,3})\s+(.+)$/.exec(trimmed);
    if (headingMatch) {
      const level = Math.min(3, headingMatch[1]!.length) as 1 | 2 | 3;
      blocks.push({ kind: "heading", level, text: headingMatch[2]!.trim() });
      index += 1;
      continue;
    }

    if (/^[-*]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (index < lines.length) {
        const match = /^[-*]\s+(.+)$/.exec((lines[index] ?? "").trim());
        if (!match) break;
        items.push(match[1]!.trim());
        index += 1;
      }
      blocks.push({ kind: "ul", items });
      continue;
    }

    if (/^\d+\.\s+/.test(trimmed)) {
      const items: string[] = [];
      while (index < lines.length) {
        const match = /^\d+\.\s+(.+)$/.exec((lines[index] ?? "").trim());
        if (!match) break;
        items.push(match[1]!.trim());
        index += 1;
      }
      blocks.push({ kind: "ol", items });
      continue;
    }

    const paragraphLines: string[] = [];
    while (index < lines.length) {
      const current = (lines[index] ?? "").trim();
      if (
        !current ||
        current.startsWith("```") ||
        /^#{1,3}\s+/.test(current) ||
        /^[-*]\s+/.test(current) ||
        /^\d+\.\s+/.test(current)
      ) {
        break;
      }
      paragraphLines.push(current);
      index += 1;
    }
    if (paragraphLines.length > 0) {
      blocks.push({ kind: "paragraph", text: paragraphLines.join(" ") });
    }
  }

  return blocks;
}

const inlinePattern = /(`[^`]+`|\*\*[^*]+\*\*|\*[^*]+\*|\[[^\]]+\]\([^)]+\))/g;

function renderInline(text: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  let lastIndex = 0;
  let key = 0;

  for (const match of text.matchAll(inlinePattern)) {
    const start = match.index ?? 0;
    if (start > lastIndex) {
      nodes.push(text.slice(lastIndex, start));
    }
    const token = match[0];
    if (token.startsWith("`") && token.endsWith("`")) {
      nodes.push(<code key={key++}>{token.slice(1, -1)}</code>);
    } else if (token.startsWith("**") && token.endsWith("**")) {
      nodes.push(<strong key={key++}>{token.slice(2, -2)}</strong>);
    } else if (token.startsWith("*") && token.endsWith("*")) {
      nodes.push(<em key={key++}>{token.slice(1, -1)}</em>);
    } else if (token.startsWith("[")) {
      const linkMatch = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(token);
      if (linkMatch && safeHrefPattern.test(linkMatch[2]!.trim())) {
        nodes.push(
          <a key={key++} href={linkMatch[2]!.trim()} target="_blank" rel="noopener noreferrer">
            {linkMatch[1]}
          </a>,
        );
      } else {
        nodes.push(linkMatch ? linkMatch[1] : token);
      }
    } else {
      nodes.push(token);
    }
    lastIndex = start + token.length;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }
  return nodes;
}

/**
 * Pure React Markdown renderer for plugin README guides and changelogs.
 * Never uses dangerouslySetInnerHTML; only http/https links are rendered as anchors.
 */
export function SafeMarkdown({ source, className }: { readonly source: string; readonly className?: string }) {
  const blocks = React.useMemo(() => parseMarkdownBlocks(source), [source]);
  if (blocks.length === 0) {
    return null;
  }

  return (
    <div className={className ? `cc-markdown ${className}` : "cc-markdown"}>
      {blocks.map((block, idx) => {
        if (block.kind === "heading") {
          if (block.level === 1) return <h4 key={idx} className="cc-md-h1">{renderInline(block.text)}</h4>;
          if (block.level === 2) return <h5 key={idx} className="cc-md-h2">{renderInline(block.text)}</h5>;
          return <h6 key={idx} className="cc-md-h3">{renderInline(block.text)}</h6>;
        }
        if (block.kind === "code") {
          return (
            <pre key={idx} className="cc-md-pre">
              <code>{block.code}</code>
            </pre>
          );
        }
        if (block.kind === "ul") {
          return (
            <ul key={idx} className="cc-md-list">
              {block.items.map((item, itemIdx) => <li key={itemIdx}>{renderInline(item)}</li>)}
            </ul>
          );
        }
        if (block.kind === "ol") {
          return (
            <ol key={idx} className="cc-md-list cc-md-ol">
              {block.items.map((item, itemIdx) => <li key={itemIdx}>{renderInline(item)}</li>)}
            </ol>
          );
        }
        return <p key={idx}>{renderInline(block.text)}</p>;
      })}
    </div>
  );
}
