import { isLearnLandingType } from '../blocks/learn'
import type { PageBlock } from '../custom-blocks'
import type { LearnCourseOutline } from './course'

export type LearnLanding = { appUrl: string; courses: LearnCourseOutline[] }

type LearnLandingBlock = Extract<PageBlock, { type: 'course-programme' | 'level-test' }>

function isLearnLandingBlock(block: PageBlock): block is LearnLandingBlock {
  return isLearnLandingType(block.type)
}

export function landingCourseSlugs(blocks: readonly PageBlock[]) {
  return [
    ...new Set(
      blocks.flatMap((block) =>
        isLearnLandingBlock(block) && block.props.courseSlug ? [block.props.courseSlug] : [],
      ),
    ),
  ]
}

export function learnLandingBlockAvailable(
  block: PageBlock,
  learn: LearnLanding | null | undefined,
) {
  if (!isLearnLandingBlock(block)) return true
  const course = learn?.courses.find(({ slug }) => slug === block.props.courseSlug)
  return Boolean(course && (block.type !== 'level-test' || course.hasPlacement))
}
