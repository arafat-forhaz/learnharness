import { PARTS_0_TO_2 } from './part0to2';
import { PARTS_3_TO_5 } from './part3to5';
import { PARTS_6_TO_9 } from './part6to9';
import type { CoursePart } from '../types/course';

export const COURSE_PARTS: CoursePart[] = [
  ...PARTS_0_TO_2,
  ...PARTS_3_TO_5,
  ...PARTS_6_TO_9,
];

export const TOTAL_EXERCISES = COURSE_PARTS.reduce(
  (sum, part) => sum + part.exercises.length,
  0
);

export const TOTAL_READ_MINUTES = COURSE_PARTS.reduce(
  (sum, part) => sum + part.readTimeMinutes,
  0
);
