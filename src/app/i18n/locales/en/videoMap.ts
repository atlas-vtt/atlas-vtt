import type { Message } from '../../types';

export const videoMap = {
  'videoMap.tooLarge': 'The video is larger than {size}, the most an animated map may take.',
  'videoMap.unplayable': 'The video cannot be played here. Animated maps need WebM (VP8 or VP9) or MP4 (H.264).',
  'videoMap.tokenTooLarge': 'The file is larger than {size}, the most a token\'s moving art may take.',
  'videoMap.tokenUnplayable': 'The video cannot be played here. Token videos need WebM (VP8 or VP9) or MP4 (H.264).',
} as const satisfies Record<string, Message>;
