export { cleanLine } from './normalize';
export { parseIngredientBlock, parseIngredientLine } from './parse';
export { flagReasons, needsReview, type FlagInput } from './flag';
export { isEquipmentItem } from './equipment';
export { componentParts, findComponent, NO_PARTS, type ComponentParts } from './component';
export { singularize, singularizePhrase } from './singular';
export {
  UNIT_TABLE,
  UNSUPPORTED_MEASURE_WORDS,
  buildUnitIndex,
  getUnit,
  impliesOne,
  isContainerUnit,
  normalizeUnit,
  unitKind,
  type UnitDefinition,
  type UnitKind,
} from './units';
export {
  buildCatalogIndex,
  compoundParts,
  matchCanonical,
  matchLineItem,
  matchWithIndex,
  type CanonicalMatch,
  type CatalogEntry,
  type CatalogIndex,
  type MatchMethod,
} from './match';
export {
  flagging,
  reviewReasonsWithMatch,
  toRecipeIngredientRows,
  type RecipeIngredientRow,
} from './rows';
export type {
  FlagReason,
  PackageSize,
  ParsedIngredient,
  PositionedIngredient,
  ReviewReason,
} from './types';
export { PARSER_VERSION } from './version';
export { buildParserReading, type ParserReading } from './reading';
export {
  BATCHES,
  DEFAULT_BATCH,
  batchLabel,
  batchTimes,
  formatAmountText,
  roundAmount,
  scaleAmount,
  scaleLineText,
  servesText,
  type ScalableLine,
} from './scale';
export { buildLineText, formatAmountRange, writtenAmount, type LineFields } from './line-text';
export { displayUnit } from './units-display';
export { likelyMatches, MAX_PILLS, type PillEntry } from './likely-matches';
