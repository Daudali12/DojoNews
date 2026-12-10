import React from "react";

function inlineParts(text, keyPrefix) {
  const pattern = /(\[[^\]]+\]\([^\s)]+\)|\*\*[^*]+\*\*|__[^_]+__|\*[^*\n]+\*|_[^_\n]+_|`[^`]+`)/g;
  const parts = String(text).split(pattern);
  return parts.map((part, index) => {
    const key = `${keyPrefix}-${index}`;
    const link = part.match(/^\[([^\]]+)\]\(([^\s)]+)\)$/);
    if (link) {
      try {
        const url = new URL(link[2], window.location.origin);
        if (!["https:", "http:"].includes(url.protocol)) return link[1];
        return <a href={url.href} key={key} rel="noopener noreferrer" target="_blank">{link[1]}</a>;
      } catch {
        return link[1];
      }
    }
    if ((part.startsWith("**") && part.endsWith("**")) || (part.startsWith("__") && part.endsWith("__"))) {
      return <strong key={key}>{part.slice(2, -2)}</strong>;
    }
    if ((part.startsWith("*") && part.endsWith("*")) || (part.startsWith("_") && part.endsWith("_"))) {
      return <em key={key}>{part.slice(1, -1)}</em>;
    }
    if (part.startsWith("`") && part.endsWith("`")) return <code key={key}>{part.slice(1, -1)}</code>;
    return part;
  });
}

export default function MarkdownBody({ children }) {
  const blocks = String(children || "").trim().split(/\n\s*\n/);
  return blocks.map((block, blockIndex) => {
    const lines = block.split("\n");
    const key = `block-${blockIndex}`;
    const heading = lines.length === 1 && lines[0].match(/^(#{1,4})\s+(.+)$/);
    if (heading) {
      const level = heading[1].length;
      const content = inlineParts(heading[2], key);
      if (level === 1) return <h2 key={key}>{content}</h2>;
      if (level === 2) return <h3 key={key}>{content}</h3>;
      if (level === 3) return <h4 key={key}>{content}</h4>;
      return <h5 key={key}>{content}</h5>;
    }
    if (lines.every((line) => /^\s*[-*+]\s+/.test(line))) {
      return <ul key={key}>{lines.map((line, index) => <li key={`${key}-${index}`}>{inlineParts(line.replace(/^\s*[-*+]\s+/, ""), `${key}-${index}`)}</li>)}</ul>;
    }
    if (lines.every((line) => /^\s*\d+[.)]\s+/.test(line))) {
      return <ol key={key}>{lines.map((line, index) => <li key={`${key}-${index}`}>{inlineParts(line.replace(/^\s*\d+[.)]\s+/, ""), `${key}-${index}`)}</li>)}</ol>;
    }
    if (lines.every((line) => /^\s*>\s?/.test(line))) {
      return <blockquote key={key}>{lines.map((line, index) => <p key={`${key}-${index}`}>{inlineParts(line.replace(/^\s*>\s?/, ""), `${key}-${index}`)}</p>)}</blockquote>;
    }
    return <p key={key}>{lines.map((line, index) => <React.Fragment key={`${key}-${index}`}>{index > 0 && <br />}{inlineParts(line, `${key}-${index}`)}</React.Fragment>)}</p>;
  });
}
