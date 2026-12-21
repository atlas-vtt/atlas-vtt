import React from 'react';

/**
 * A sentence with some of its `{name}` placeholders still standing, each set apart as it is filled
 * in: the translation keeps its word order, and the value (a template's name) reads as a name.
 */
export function Emphasised({ text, values }: { text: string; values: Readonly<Record<string, string>> }): React.JSX.Element {
  const parts = text.split(/(\{\w+\})/);
  return (
    <>
      {parts.map((part, index) => {
        const value = /^\{\w+\}$/.test(part) ? values[part.slice(1, -1)] : undefined;
        return value === undefined ? <React.Fragment key={index}>{part}</React.Fragment> : <em key={index} className="asi-scan-name">{value}</em>;
      })}
    </>
  );
}
