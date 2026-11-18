// The score-card row from docs/DESIGN.md: label, dotted leader, value.
export function ScoreRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="score-row">
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}
