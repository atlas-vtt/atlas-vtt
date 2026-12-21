/** Where a book's PDF comes from: a file of the vault, or one dropped or picked from the computer. */
export type BookSource =
  | { readonly kind: 'vault'; readonly path: string }
  | { readonly kind: 'file'; readonly name: string };
