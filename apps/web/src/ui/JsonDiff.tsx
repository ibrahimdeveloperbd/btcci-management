// Shows only the fields that changed between two audit snapshots.
export function JsonDiff(props: { before: Record<string, unknown> | null; after: Record<string, unknown> | null; labels: { before: string; after: string } }) {
  const keys = [...new Set([...Object.keys(props.before ?? {}), ...Object.keys(props.after ?? {})])]
    .filter((k) => !["updated_at", "updated_by", "row_version", "created_at", "created_by"].includes(k))
    .filter((k) => JSON.stringify(props.before?.[k]) !== JSON.stringify(props.after?.[k]));
  if (keys.length === 0) return null;
  return (
    <table className="w-full text-xs">
      <thead><tr className="text-left text-slate-500"><th className="py-1 pr-3" /><th className="py-1 pr-3">{props.labels.before}</th><th className="py-1">{props.labels.after}</th></tr></thead>
      <tbody>
        {keys.map((k) => (
          <tr key={k} className="align-top">
            <th scope="row" className="py-1 pr-3 text-left font-mono font-normal text-slate-600">{k}</th>
            <td className="break-all py-1 pr-3 font-mono text-red-700">{props.before && k in props.before ? JSON.stringify(props.before[k]) : ""}</td>
            <td className="break-all py-1 font-mono text-emerald-700">{props.after && k in props.after ? JSON.stringify(props.after[k]) : ""}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
