/**
 * [INPUT]: Uses React JSX and the localized category-share shape from @/lib/agents
 * [OUTPUT]: Exports BaseDonut, the chart shape used by Base dashboards
 * [NOTE]: Does not carry its own width or height — a shape that sizes itself cannot be reused by a second layout
 * [POS]: Shared chart shape for Expense Tracker surface
 * [PROTOCOL]: Update this header when making changes.
 */

type Slice = { label: string; value: number; tone: string };

/* ── 分类占比 ────────────────────────────────────────────────────
 * 角度按真实求和算出来——画一个跟表里对不上的环，这张图就成了装饰。
 * 中心那枚洞用 --app-bg 抠：产品的 dashboard 卡片就坐在这个底色上，
 * 换成透明会在深色主题下露出下面那圈弧。
 * ────────────────────────────────────────────────────────── */
export function BaseDonut({ slices, hole = 0.5 }: { slices: readonly Slice[]; hole?: number }) {
  const total = slices.reduce((sum, slice) => sum + slice.value, 0);
  let angle = -Math.PI / 2;
  return (
    <svg viewBox="0 0 80 80" aria-hidden="true">
      {slices.map((slice) => {
        const sweep = (slice.value / total) * Math.PI * 2;
        const x1 = 40 + 38 * Math.cos(angle);
        const y1 = 40 + 38 * Math.sin(angle);
        angle += sweep;
        const x2 = 40 + 38 * Math.cos(angle);
        const y2 = 40 + 38 * Math.sin(angle);
        return (
          <path
            key={slice.label}
            d={`M40 40 L${x1.toFixed(1)} ${y1.toFixed(1)} A38 38 0 ${sweep > Math.PI ? 1 : 0} 1 ${x2.toFixed(1)} ${y2.toFixed(1)} Z`}
            fill={slice.tone}
          />
        );
      })}
      <circle cx="40" cy="40" r={38 * hole} fill="var(--app-bg)" />
    </svg>
  );
}
