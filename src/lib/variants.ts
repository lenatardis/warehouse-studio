/** `{ package: "0805", tolerance: "1%" }` → `package 0805 · tolerance 1%` */
export function formatAttributes(attributes: unknown): string {
  if (!attributes || typeof attributes !== 'object' || Array.isArray(attributes)) return '—';
  const parts = Object.entries(attributes).map(
    ([key, value]) => `${key.replace(/_/g, ' ')} ${String(value)}`,
  );
  return parts.length ? parts.join(' · ') : '—';
}
