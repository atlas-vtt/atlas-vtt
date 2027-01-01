import React from 'react';
import { motion, useIsPresent } from 'framer-motion';

/** A closing dialog releases focus and shortcuts while AnimatePresence keeps it on screen. */
export function DialogOverlay(props: React.ComponentProps<typeof motion.div>): React.JSX.Element {
  const present = useIsPresent();
  return <motion.div {...props} inert={!present} />;
}
