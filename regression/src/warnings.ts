import path from 'node:path';

/**
 * Story files whose captures must report no warning. The run fails when one
 * does: a warning such as "passed only after a retake" is a flake that the
 * image checks pass anyway. A file is added here once its stories have run
 * without a warning, since the other stories warn now and then.
 */
export const WARNING_FREE_FILES: readonly string[] = [
  'stories/PinnedAnchor.stories.ts',
  'stories/PinnedScrollState.stories.ts',
  'stories/ScrollReaction.stories.ts',
];

/**
 * The diagnostics directory of the storycap plugin, where it lists the
 * warnings of a run. Set explicitly, since its default depends on the
 * directory Vitest was started from.
 */
export const DIAGNOSTICS_DIR: string = path.join(
  import.meta.dirname,
  '..',
  '__storycap_diagnostics__',
);
