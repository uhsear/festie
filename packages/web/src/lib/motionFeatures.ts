// The LazyMotion feature bundle behind a real dynamic import. main.tsx used to write
// import('motion/react').then(m => m.domAnimation), but motion/react was already a static import
// of first paint, so the import split nothing. This module is the only one that pulls domAnimation.
import { domAnimation } from 'motion/react';

export default domAnimation;
