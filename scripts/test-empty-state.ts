/**
 * EmptyState 的三档契约（C3-b 底座）。
 *
 * 守的是「结构 + 样式契约」，不是像素：
 *   - 三档徽章尺寸 44 / 52 / 64，标题 16/700（inline 14/600），说明 14（inline 12），hint 12；
 *   - title / description / hint 各自为空时不渲染节点，三个都空时连 .empty-copy 都不出现；
 *   - actions slot 没给就不渲染容器；
 *   - 默认图标 Box，传 icon 覆盖；
 *   - 无障碍：根节点 role="status"，徽章 aria-hidden，标题是真实文本。
 *
 * 为什么不渲染真 DOM：仓库里组件结构测试的既有做法是解析 SFC 模板 AST + compileStyle
 * （见 test-model-settings-layout.mjs），像素级版式交给后续批次的浏览器验收。
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import type { ElementNode, NodeTypes, TemplateNode } from "@vue/compiler-core";
import { compileStyle, parse } from "@vue/compiler-sfc";

const root = path.resolve(import.meta.dirname, "..");
const file = path.join(root, "app/components/EmptyState.vue");
const source = readFileSync(file, "utf8");
const { descriptor, errors } = parse(source, { filename: "EmptyState.vue" });
assert.deepEqual(errors, [], "EmptyState.vue 必须能被 SFC 解析器解析");

const template = descriptor.template;
assert.ok(template, "组件要有 template 块");
const ast = template.ast as TemplateNode;

type AnyNode = TemplateNode & { tag?: string; props?: unknown[]; children?: AnyNode[] };
const ELEMENT = 1 as NodeTypes["ELEMENT"];
const ATTRIBUTE = 6 as NodeTypes["ATTRIBUTE"];
const DIRECTIVE = 7 as NodeTypes["DIRECTIVE"];

function walk<T extends AnyNode>(node: AnyNode, predicate: (node: AnyNode) => boolean): T | undefined {
  if (predicate(node)) return node as unknown as T;
  for (const child of node.children ?? []) {
    const found = walk<T>(child, predicate);
    if (found) return found;
  }
  return undefined;
}

function nodesOf(node: AnyNode): AnyNode[] {
  return (node.children ?? []).filter((child) => child.type === ELEMENT);
}

function staticAttr(node: AnyNode, name: string): string | undefined {
  for (const prop of (node.props ?? []) as Array<{ type: number; name: string; value?: { content: string } }>) {
    if (prop.type === ATTRIBUTE && prop.name === name) return prop.value?.content;
  }
  return undefined;
}

function directive(node: AnyNode, name: string): string | undefined {
  // `:class` 解析成 name=bind / arg=class，`v-if` 解析成 name=if / 无 arg，这里两种都认。
  for (const prop of (node.props ?? []) as Array<{ type: number; name: string; arg?: { content: string }; exp?: { content: string } }>) {
    if (prop.type !== DIRECTIVE) continue;
    if (prop.name === name || prop.arg?.content === name) return prop.exp?.content;
  }
  return undefined;
}

function byClass(scope: AnyNode, className: string): AnyNode | undefined {
  return walk<AnyNode>(scope, (node) =>
    node.type === ELEMENT && (staticAttr(node, "class") ?? "").split(/\s+/).includes(className));
}

function expectClass(node: AnyNode | undefined, className: string, what: string): AnyNode {
  assert.ok(node, `找不到${what}（.${className}）`);
  return node;
}

// ── 模板结构 ─────────────────────────────────────────────────────────
const rootNode = expectClass(byClass(ast, "empty-state"), "empty-state", "空态根节点");
assert.equal(rootNode.tag, "div", "根节点是 div");
assert.equal(staticAttr(rootNode, "role"), "status", "空态不是错误但需要被读屏播报，根节点用 role=status");
assert.match(directive(rootNode, "class") ?? "", /is-/, "根节点按 tier 拼接 is-<tier> 类");
assert.match(directive(rootNode, "class") ?? "", /tier/, "档位类来自 tier 属性");

// 徽章：装饰性，读屏不可见
const mark = expectClass(byClass(rootNode, "empty-mark"), "empty-mark", "图标徽章");
assert.equal(staticAttr(mark, "aria-hidden"), "true", "徽章是装饰，必须对读屏隐藏");
assert.equal(nodesOf(mark).length, 1, "徽章里只放图标槽");
const iconSlot = nodesOf(mark)[0]!;
assert.equal(iconSlot.tag, "slot", "徽章里是可覆盖的 icon 槽");
assert.equal(staticAttr(iconSlot, "name"), "icon");
const iconComponent = walk<AnyNode>(iconSlot, (node) => node.type === ELEMENT && node.tag === "component");
assert.ok(iconComponent, "默认图标用 <component :is>");
const iconExp = directive(iconComponent!, "is") ?? "";
assert.match(iconExp.replace(/\s+/g, " "), /icon \|\| Box/, "默认图标是 Box，传 icon 时覆盖");
assert.match(source, /import \{ Box \} from "@element-plus\/icons-vue"/, "默认图标从 Element 图标包导入");
assert.equal(walk<AnyNode>(iconSlot, (node) => node.type === ELEMENT && node.tag === "el-empty"), undefined, "空态不依赖 el-empty");

// 文案：三个都为空时连容器都不渲染
const copy = expectClass(byClass(rootNode, "empty-copy"), "empty-copy", "文案容器");
assert.equal(
  (directive(copy, "if") ?? "").replace(/\s+/g, " "),
  "title || description || hint",
  "标题、说明、补充都为空时不渲染空的文案容器",
);
const title = expectClass(byClass(copy, "empty-title"), "empty-title", "标题节点");
assert.equal(title.tag, "strong", "标题用 strong（与 ErrorState 的 error-title 一致）");
assert.equal(directive(title, "if"), "title", "没传 title 就不渲染标题");
const titleText = walk<AnyNode>(title, (node) => node.type === 5);
assert.equal((titleText as { content?: { content: string } } | undefined)?.content?.content, "title", "标题渲染传入的文本");

const desc = expectClass(byClass(copy, "empty-desc"), "empty-desc", "说明节点");
assert.equal(desc.tag, "p", "说明用 p");
assert.equal(directive(desc, "if"), "description", "没传 description 就不渲染说明");

const hint = expectClass(byClass(copy, "empty-hint"), "empty-hint", "补充节点");
assert.equal(hint.tag, "p", "补充说明用 p");
assert.equal(directive(hint, "if"), "hint", "没传 hint 就不渲染补充节点");

// 操作：没给 slot 就不渲染容器
const actions = expectClass(byClass(rootNode, "empty-actions"), "empty-actions", "操作容器");
assert.equal(directive(actions, "if"), "$slots.default", "调用方没给默认 slot 时不渲染操作容器");
const defaultSlot = nodesOf(actions)[0];
assert.equal(defaultSlot?.tag, "slot", "操作容器里是默认 slot");
assert.equal(staticAttr(defaultSlot!, "name"), undefined, "默认 slot 不带 name");

// 组件层：三档 + 默认值 + 文案属性
const script = descriptor.scriptSetup?.content ?? "";
assert.match(script, /tier\?: "inline" \| "panel" \| "hero"/, "tier 只接受 inline / panel / hero");
assert.match(script, /title\?: string/, "支持 title");
assert.match(script, /description\?: string/, "支持 description");
assert.match(script, /hint\?: string/, "支持 hint");
assert.match(script, /icon\?: Component/, "支持自定义 icon");
assert.match(script, /tier: "inline"/, "默认档位是 inline");
assert.match(script, /icon: undefined/, "icon 默认空，交给 Box 兜底");

// ── 样式契约 ─────────────────────────────────────────────────────────
function compiledStyle(): string {
  const blocks = descriptor.styles.map((style) => {
    const result = compileStyle({
      source: style.content,
      filename: "EmptyState.vue",
      id: "data-v-empty-state",
      scoped: Boolean(style.scoped),
    });
    assert.deepEqual(result.errors, [], "样式块必须能编译");
    return result.code;
  });
  assert.equal(blocks.length, 1, "组件只有一个 scoped 样式块");
  return blocks.join("\n").replace(/\[data-v-[\w-]+\]/g, "");
}
const css = compiledStyle();

function declarations(selector: string): string {
  const pattern = new RegExp(`${selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*\\{([^}]*)\\}`, "u");
  const matched = pattern.exec(css);
  assert.ok(matched, `样式里要有 ${selector} 规则`);
  return matched![1]!.replace(/\s+/g, " ").trim();
}
function declaration(selector: string, property: string): string {
  const found = new RegExp(`(?:^|;| )${property}\\s*:\\s*([^;]+);`, "u").exec(declarations(selector));
  assert.ok(found, `${selector} 里要有 ${property}`);
  return found![1]!.trim();
}

// 三档徽章尺寸
assert.equal(declaration(".empty-mark", "width"), "44px", "默认（inline）徽章 44px");
assert.equal(declaration(".empty-mark", "height"), "44px");
assert.equal(declaration(".is-panel .empty-mark", "width"), "52px", "panel 徽章 52px");
assert.equal(declaration(".is-panel .empty-mark", "height"), "52px");
assert.equal(declaration(".is-hero .empty-mark", "width"), "64px", "hero 徽章 64px");
assert.equal(declaration(".is-hero .empty-mark", "height"), "64px");
assert.equal(declaration(".is-hero .empty-mark", "background"), "var(--grad-brand)", "hero 用渐变徽章，不用灰插画");
assert.equal(declaration(".is-hero .empty-mark", "color"), "var(--on-brand)", "渐变上的图标用 on-brand");

// 标题与说明字号
assert.equal(declaration(".empty-title", "font-size"), "16px", "标题 16px");
assert.equal(declaration(".empty-title", "font-weight"), "700", "标题 700");
assert.equal(declaration(".is-inline .empty-title", "font-size"), "14px", "inline 标题降到 14px");
assert.equal(declaration(".is-inline .empty-title", "font-weight"), "600");
assert.equal(declaration(".empty-desc", "font-size"), "14px", "panel/hero 说明 14px");
assert.equal(declaration(".is-inline .empty-desc", "font-size"), "12px", "inline 说明 12px");
assert.equal(declaration(".empty-hint", "font-size"), "12px", "hint 12px");

// 根字号必须显式声明：main.css 的历史全局 `.empty-state` 还带着 12px，
// 组件不声明就会把它继承给插槽里的裸文本（B1 浏览器验收时实测到过）。
assert.equal(declaration(".empty-state", "font-size"), "14px", "根字号显式声明，不依赖外层 .empty-state 的继承");
assert.equal(declaration(".is-inline", "font-size"), "12px", "inline 档根字号 12px");

// 高度：只有 panel / hero 需要撑起内容区
assert.equal(declaration(".is-panel", "min-height"), "200px", "panel 最小高 200");
assert.equal(declaration(".is-hero", "min-height"), "300px", "hero 最小高 300");
assert.equal(new RegExp("\\.is-inline[^{]*\\{[^}]*min-height", "u").test(css), false, "inline 不设最小高度，跟随容器");

// 令牌与字号纪律：组件里不许出现十六进制色，字号只用六档 + 徽章字形三档
assert.equal(/#[0-9a-fA-F]{3,8}/u.test(css), false, "组件样式里不许写十六进制颜色，一律用 var(--xxx)");
const sizes = [...css.matchAll(/font-size:\s*(\d+)px/gu)].map((matched) => Number(matched[1]));
assert.ok(sizes.length >= 4, "样式里应至少声明四处字号");
for (const size of sizes) {
  assert.ok([12, 14, 16, 18, 20, 22, 26].includes(size), `字号 ${size}px 不在允许档位（12/14/16/18/20/22/26）`);
}
assert.equal(sizes.includes(13) || sizes.includes(15) || sizes.includes(17), false, "不许出现 13/15/17px");

console.log("EmptyState passed: inline 44 / panel 52 / hero 64 gradient badge, 16/700 title with 14/12 description,"
  + " empty hint and actions render nothing, Box default icon overridable, role=status with decorative mark aria-hidden.");
