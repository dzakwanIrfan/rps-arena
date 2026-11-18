// The score-card row (.claude/rules/ui-design.md): label, a leader of pixel dots, value. E2E scripts read the
// dt/dd pairs by label, so labels are a contract (UX_AUDIT.md section 9).
export function ScoreRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="score-row">
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}
