import { createContext } from 'react';

/** The element a dialog lies in, over all of it and clipping nothing: a select's list opens there, above the dialog's own foot. `null` outside a dialog. */
export const DialogLayer = createContext<HTMLElement | null>(null);
