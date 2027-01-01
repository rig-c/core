/** The shipped guide's reader and the failure lines that point to it. */
export {
  COMPILE_ERROR_SECTION, GUIDE_BIN, GUIDE_FILE, GUIDE_RULE_KNOWN, GUIDE_RULES, GUIDE_RULE_TABLES_ELSEWHERE, GUIDE_SECTION_KNOWN,
  compileErrorLine, failLine, guidePointer, refusalLine, type GuideAnswer,
} from './guide/contract.ts';
export { guideAnswer } from './guide/answer.ts';
export { guideHeadings, guideSections, numberingFaults, type GuideHeading, type GuideSection } from './guide/markdown.ts';
export { nearestNames } from './guide/nearest.ts';
export { allRuleRows, familySpells, guideRows, rowsFor, type GuideRow, type GuideTexts } from './guide/rows.ts';
