import { useMemo, useState } from 'react';
import { useFonts } from '../lib/fonts';

export function FontPicker({ value, onChange }: { value: string; onChange: (family: string) => void }) {
  const families = useFonts((s) => s.families);
  const [query, setQuery] = useState('');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = q ? families.filter((f) => f.name.toLowerCase().includes(q)) : families;
    return list.slice(0, 400);
  }, [families, query]);

  const hasValue = families.some((f) => f.name === value);

  return (
    <div className="font-picker">
      <input placeholder={`Search ${families.length} fonts…`} value={query} onChange={(e) => setQuery(e.target.value)} />
      <select size={7} value={value} onChange={(e) => onChange(e.target.value)}>
        {!hasValue && <option value={value}>{value} (missing)</option>}
        {filtered.map((f) => (
          <option key={f.name} value={f.name} style={{ fontFamily: `"${f.name}", sans-serif` }}>
            {f.name}
            {f.faces.length > 1 ? `  (${f.faces.length})` : ''}
          </option>
        ))}
      </select>
    </div>
  );
}
