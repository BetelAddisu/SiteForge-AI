/** Social import limits, shared by the server and the Social tab. */
export const SOCIAL_LIMITS = {
  /** Photos kept per project (all imports together). */
  maxPhotosPerProject: 120,
  /** Photos in one import (one upload or one export). */
  maxPhotosPerSource: 60,
  /** Imports per project. */
  maxSources: 12,
} as const;
