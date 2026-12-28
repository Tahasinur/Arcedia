'use client';

/** Auto-submitting sort select that stays synchronized across Back/Forward and filter resets. */
export function SearchSortSelect({
  defaultValue,
  options,
}: {
  defaultValue: string;
  options: { value: string; label: string }[];
}) {
  return (
    <select
      key={defaultValue}
      id="sort"
      name="sort"
      defaultValue={defaultValue}
      onChange={(e) => e.currentTarget.form?.requestSubmit()}
      className="field min-h-[44px] w-auto py-2 sm:min-h-[40px]"
    >
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}
