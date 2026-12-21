import React from 'react';
import { BookHeader } from '../../src/ui/panel/BookHeader';

/**
 * A stand-in for a book's shell, drawn by `shell`, under the book's real header: tests that mock `BookShell` for its
 * laid-out screens keep the header, which names the book.
 */
export function withHeader<P extends object>(shell: (props: P) => React.JSX.Element): (props: P) => React.JSX.Element {
  return (props) => React.createElement(React.Fragment, null, React.createElement(BookHeader), React.createElement(shell, props));
}
