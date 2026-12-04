/**
 * 危险操作确认框：默认焦点与危险色。
 *
 * 这里能自动守住的是「选项」这一层：不自动聚焦确认键、确认键带危险类、取消键文案可自定义。
 * 真实焦点落点与配色由浏览器验收（见交付报告），脚本不启动浏览器。
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dangerConfirmOptions, SAFE_ACTION_SELECTOR } from "../app/utils/confirm-danger";

const options = dangerConfirmOptions({ title: "取消任务", message: "m", confirmText: "确认取消", cancelText: "保留任务" });
assert.equal(options.autofocus, false, "危险确认不能自动聚焦确认键");
assert.equal(options.confirmButtonClass, "is-danger-confirm", "确认键要带危险类，样式在 main.css");
assert.equal(options.cancelButtonText, "保留任务", "安全操作的文案由调用方决定");
assert.equal(options.confirmButtonText, "确认取消");
assert.equal(options.closeOnClickModal, false, "点遮罩不该关掉一个危险确认");
assert.equal(options.distinguishCancelAndClose, true);

const fallback = dangerConfirmOptions({ title: "删除角色", message: "m", confirmText: "删除" });
assert.equal(fallback.cancelButtonText, "取消", "没写安全操作文案时退回「取消」");
assert.equal(fallback.type, "warning");

// 安全操作显式标在取消键上，独立于 Element Plus 的按钮类型和配色。
assert.equal(SAFE_ACTION_SELECTOR, `button.${options.cancelButtonClass}`);
assert.notEqual(options.cancelButtonClass, options.confirmButtonClass);

// 样式：确认键用实底危险色，且只作用于这一个类
const css = readFileSync(new URL("../app/assets/css/main.css", import.meta.url), "utf8");
const rule = css.split("\n").find((line) => line.includes(".el-button.is-danger-confirm"));
assert.ok(rule, "main.css 里要有危险确认键的样式规则");
assert.match(rule!, /is-danger-confirm/);
const block = css.slice(css.indexOf(rule!), css.indexOf(rule!) + 400);
assert.match(block, /--el-button-bg-color: var\(--red\)/, "危险确认键用 --red 实底");

// 三处危险操作都走同一个入口，不再各写一份 ElMessageBox.confirm
const sources: Array<[string, RegExp]> = [
  ["../app/pages/tasks.vue", /confirmText: "确认取消"/],
  ["../app/pages/characters/index.vue", /confirmText: "删除"/],
  ["../app/components/MemoryWorkspace.vue", /confirmText: "永久删除条目"/],
  ["../app/components/MemoryWorkspace.vue", /confirmText: `永久删除 \$\{count\} 条`/],
];
for (const [file, pattern] of sources) {
  const text = readFileSync(new URL(file, import.meta.url), "utf8");
  assert.match(text, /confirmDanger\(/, `${file} 要用 confirmDanger`);
  assert.match(text, pattern, `${file} 的危险确认文案要保持原样`);
}
const tasks = readFileSync(new URL("../app/pages/tasks.vue", import.meta.url), "utf8");
assert.ok(tasks.includes('cancelText: "保留任务"'), "取消任务的安全操作是「保留任务」");

console.log("✓ 危险确认：不自动聚焦确认键 / 危险色 / 安全文案 / 三处接线，全部通过");
