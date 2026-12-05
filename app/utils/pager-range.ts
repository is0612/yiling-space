/**
 * 分页范围文字：`1–20 / 共 42 条`。
 *
 * PagerBar 与各页面自己渲染的范围文字共用这一份计算 —— 同一句话不能有两种算法，
 * 否则每页最后一条的 end 值迟早会对不上。
 *
 * total 为 0 时不编造范围（不写 `0–0`），只给总数。
 */
export function pagerRangeText(page: number, pageSize: number, total: number, unit = "条"): string {
  if (total <= 0) return `共 0 ${unit}`;
  const start = (page - 1) * pageSize + 1;
  const end = Math.min(total, page * pageSize);
  return `${start}–${end} / 共 ${total} ${unit}`;
}
