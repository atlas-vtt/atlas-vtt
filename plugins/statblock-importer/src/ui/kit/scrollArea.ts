/**
 * Marks an element that scrolls as one of Atlas's scroll areas. Atlas hides the native scrollbar of every element
 * that carries a class beginning with `atlas-` and draws its own over the content: a thin thumb at the inner edge,
 * shown while the area scrolls or the pointer is in it, which takes no width from what lies in the area. The plugin
 * runs only beside Atlas, so its lists take Atlas's scrollbar by carrying such a class, on a tag Atlas accepts (a
 * `div` is one).
 */
export const SCROLL_AREA = 'atlas-importer-scroll';
