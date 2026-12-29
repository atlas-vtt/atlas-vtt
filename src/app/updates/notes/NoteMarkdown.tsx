import React from 'react';
import { parseBlocks, type Block } from './markdownBlocks';
import type { Inline } from './markdownInline';

function InlineParts({ parts }: { parts: readonly Inline[] }): React.JSX.Element {
  return <>{parts.map((part, index) => {
    switch (part.kind) {
      case 'text': return <React.Fragment key={index}>{part.text}</React.Fragment>;
      case 'code': return <code key={index}>{part.text}</code>;
      case 'strong': return <strong key={index}><InlineParts parts={part.children} /></strong>;
      case 'em': return <em key={index}><InlineParts parts={part.children} /></em>;
      case 'link': return <a key={index} href={part.href} target="_blank" rel="noopener noreferrer"><InlineParts parts={part.children} /></a>;
    }
  })}</>;
}

function Blocks({ blocks }: { blocks: readonly Block[] }): React.JSX.Element {
  return <>{blocks.map((block, index) => {
    switch (block.kind) {
      case 'heading': return <h4 key={index} className="atlas-note-markdown__heading"><InlineParts parts={block.children} /></h4>;
      case 'paragraph': return <p key={index}><InlineParts parts={block.children} /></p>;
      case 'code': return <pre key={index}><code>{block.text}</code></pre>;
      case 'list': return <ul key={index}>{block.items.map((item, at) => <li key={at}><Blocks blocks={item} /></li>)}</ul>;
    }
  })}</>;
}

/** Release notes of any part, Atlas's included, as Atlas's own small renderer reads them (`markdownBlocks.ts`). */
export function NoteMarkdown({ markdown }: { markdown: string }): React.JSX.Element {
  const blocks = React.useMemo(() => parseBlocks(markdown), [markdown]);
  return <div className="atlas-note-markdown"><Blocks blocks={blocks} /></div>;
}
