import React from 'react';
import katex from 'katex';
import 'katex/dist/katex.min.css';

interface MathTextProps {
  text: string;
  className?: string;
}

const MATH_TOKEN_RE =
  /\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]|\\\(([\s\S]+?)\\\)|\$([^\s$](?:[^$\n]*?[^\s$])?)\$/g;

export const MathText: React.FC<MathTextProps> = ({ text, className }) => {
  if (!text) return null;

  const nodes: React.ReactNode[] = [];
  let lastIndex = 0;
  let keyIdx = 0;

  MATH_TOKEN_RE.lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = MATH_TOKEN_RE.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(
        <React.Fragment key={`txt-${keyIdx++}`}>
          {text.slice(lastIndex, match.index)}
        </React.Fragment>
      );
    }

    const displayTex = match[1] ?? match[2];
    const inlineTex = match[3] ?? match[4];
    const tex = (displayTex ?? inlineTex ?? '').trim();
    const displayMode = displayTex !== undefined;

    try {
      const html = katex.renderToString(tex, {
        displayMode,
        throwOnError: false,
        strict: false,
      });
      nodes.push(
        <span
          key={`math-${keyIdx++}`}
          className={displayMode ? 'math-block' : 'math-inline'}
          dangerouslySetInnerHTML={{ __html: html }}
        />
      );
    } catch {
      nodes.push(
        <React.Fragment key={`raw-${keyIdx++}`}>{match[0]}</React.Fragment>
      );
    }

    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < text.length) {
    nodes.push(
      <React.Fragment key={`txt-${keyIdx++}`}>{text.slice(lastIndex)}</React.Fragment>
    );
  }

  return <span className={className}>{nodes}</span>;
};
