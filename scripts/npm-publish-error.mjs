/**
 * @param {number | null | undefined} exitCode
 * @param {string} text
 * @returns {"already-published" | "fail"}
 */
export function classifyPublishFailure(exitCode, text) {
  const blob = String(text ?? "");
  const overPrevious =
    /cannot publish over (the )?previously (staged|published) version/i.test(
      blob
    );
  if (/\bE409\b/.test(blob) && overPrevious) return "already-published";
  if (/\bE403\b/.test(blob) && overPrevious) return "already-published";
  if (/You cannot publish over the previously published versions/i.test(blob)) {
    return "already-published";
  }
  if (
    (exitCode === 1 || /\b409\b/.test(blob)) &&
    /version already exists/i.test(blob)
  ) {
    return "already-published";
  }
  return "fail";
}
