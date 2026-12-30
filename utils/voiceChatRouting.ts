export function shouldOpenChatAfterVoice(res: any, isRevising = false): boolean {
  if (!res) return false;
  if (isRevising) return true;
  if (res.offline) return false;
  if (res.success === false) return false;
  if (res.pendingPlan) return true;
  if (
    Array.isArray(res.suggestedLinks) &&
    res.suggestedLinks.some((s: any) => !s?.resolved)
  ) {
    return true;
  }
  if (res.overlapChoice && !res.overlapChoice.resolvedMode) return true;

  const reply = String(res.reply || '').trim();
  const receiptCount = Array.isArray(res.receiptItems) ? res.receiptItems.length : 0;

  if (receiptCount === 0 && reply.length > 0) return true;

  if (/[?؟]/.test(reply)) return true;

  return false;
}
