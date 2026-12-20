import path from 'node:path';

/**
 * Story files whose captures must report no warning. The run fails when one
 * does: a warning such as "passed only after a retake" is a flake that the
 * image checks pass anyway. A file is added here once its stories have run
 * without a warning, since the other stories warn now and then.
 */
export const WARNING_FREE_FILES: readonly string[] = [
  'stories/EagerImages.stories.ts',
  'stories/PinnedAnchor.stories.ts',
  'stories/PinnedScrollState.stories.ts',
  'stories/ScrollReaction.stories.ts',
];

/**
 * Captures that must report a warning, by story file, story id and check.
 * The run fails when one does not: a check that stops catching what it looks
 * for would otherwise pass unnoticed, since a story cannot read the warnings,
 * which the plugin writes only when the tests end. Such a story is not in a
 * file of `WARNING_FREE_FILES`.
 */
export const EXPECTED_WARNINGS: readonly {
  file: string;
  id: string;
  check: string;
}[] = [
  {
    file: 'stories/LazyImages.stories.ts',
    id: 'lazyimages--lazy-attribute',
    check: 'unloadedResource',
  },
  {
    file: 'stories/LazyImages.stories.ts',
    id: 'lazyimages--intersection-observer-lazy',
    check: 'unloadedResource',
  },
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
