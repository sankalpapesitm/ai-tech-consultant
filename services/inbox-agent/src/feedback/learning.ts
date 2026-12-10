import { normalizeDraftForComparison } from "../automation/policy.js";

/** Compute word-level Levenshtein edit distance for transparent human-edit tracking. */
export function computeWordEditDistance(a: string, b: string): number {
  const wordsA = normalizeDraftForComparison(a).split(/\s+/).filter(Boolean);
  const wordsB = normalizeDraftForComparison(b).split(/\s+/).filter(Boolean);
  const m = wordsA.length;
  const n = wordsB.length;
  if (m === 0) return n;
  if (n === 0) return m;

  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const curr: number[] = [i];
    for (let j = 1; j <= n; j++) {
      const cost = wordsA[i - 1] === wordsB[j - 1] ? 0 : 1;
      curr[j] = Math.min(
        (prev[j] ?? 0) + 1,
        (curr[j - 1] ?? 0) + 1,
        (prev[j - 1] ?? 0) + cost
      );
    }
    prev = curr;
  }
  return prev[n] ?? 0;
}

export function summarizeDraftDiff(originalDraft: string, editedDraft: string): string {
  const normOrig = normalizeDraftForComparison(originalDraft);
  const normEdit = normalizeDraftForComparison(editedDraft);
  if (normOrig === normEdit) {
    return "No modifications (100% verbatim approval).";
  }
  const dist = computeWordEditDistance(normOrig, normEdit);
  const origLen = normOrig.split(/\s+/).filter(Boolean).length;
  const editLen = normEdit.split(/\s+/).filter(Boolean).length;
  return `Edited by human: word edit distance=${dist} (${origLen} -> ${editLen} words).`;
}

export function synthesizePromptImprovement(
  currentInstructions: string,
  recentFeedbackNotes: string[],
  editPatternsCount: number
): string {
  const uniqueNotes = Array.from(new Set(recentFeedbackNotes.map((n) => n.trim()).filter(Boolean))).slice(0, 5);
  const additions =
    uniqueNotes.length > 0
      ? uniqueNotes.map((n) => `- Human reviewer guidance: ${n}`).join("\n")
      : `- Emphasize concise, grounded documentation steps observed across ${editPatternsCount} reviewed drafts.`;
  return `${currentInstructions.trim()}\n\n[Feedback Refinement]\n${additions}`;
}
