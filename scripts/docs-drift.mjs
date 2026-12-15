export const MAX_DOCUMENTATION_WARNINGS = 0;
export const SHADOWING_FAILS            = true;

export function documentationWarningsFailBuild (count) {
  return count > MAX_DOCUMENTATION_WARNINGS;
}
