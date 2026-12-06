/**
 * 首屏骨架的结构断言工具（B5-3 第一阶段抽取）。
 *
 * 骨架是纯模板产物：脚本级测试永远不会因为它被删、少画一行或写死高度而失败，
 * 所以这里用 Vue 自己的模板解析器读 AST，按类名 / 指令取值，不依赖行号，也不看像素。
 *
 * 这个文件只提供「怎么读模板」，不提供「骨架应该长什么样」——
 * 每个页面该有几行文字、几个入口、哪些类名，仍留在各自测试文件里断言，
 * 避免把四个页面强行统一成同一种骨架。
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parse as parseSfc } from "@vue/compiler-sfc";

/** 模板 AST 里用得到的字段（compiler 的元素节点 = 1，根节点 = 0，指令 = 7，普通属性 = 6） */
export type SkeletonNode = {
  type: number;
  tag?: string;
  props?: Array<{ type: number; name?: string; value?: { content?: string }; exp?: { content?: string } }>;
  children?: SkeletonNode[];
};

/** 读文件原文。路径相对仓库根，例如 "app/pages/users.vue"。 */
export function readSource(repoRelativePath: string): string {
  return readFileSync(new URL(`../../${repoRelativePath}`, import.meta.url), "utf8");
}

/** 解析 SFC 的模板，返回根节点。 */
export function templateAst(repoRelativePath: string): SkeletonNode {
  const { descriptor } = parseSfc(readSource(repoRelativePath), { filename: repoRelativePath });
  assert.ok(descriptor.template?.ast, `${repoRelativePath} 必须有 template`);
  return descriptor.template!.ast as unknown as SkeletonNode;
}

/** 深度收集所有元素节点（不含根节点自身），按文档顺序。 */
export function elements(node: SkeletonNode): SkeletonNode[] {
  const out: SkeletonNode[] = [];
  const visit = (item: SkeletonNode) => {
    for (const child of item.children ?? []) {
      if (child.type === 1) {
        out.push(child);
        visit(child);
      } else if (child.type === 0) visit(child);
    }
  };
  visit(node);
  return out;
}

/** 元素的静态 class 属性（不含 :class 绑定）。 */
export function nodeClass(node: SkeletonNode): string {
  const attr = (node.props ?? []).find((prop) => prop.type === 6 && prop.name === "class");
  return attr?.value?.content ?? "";
}

export function hasClass(node: SkeletonNode, name: string): boolean {
  return nodeClass(node).split(/\s+/).includes(name);
}

/** 取某个指令（v-if / v-else / v-for / v-else-if），返回指令节点本身。 */
export function directive(node: SkeletonNode, name: string) {
  return (node.props ?? []).find((prop) => prop.type === 7 && prop.name === name);
}

/** 子树里带某个 class 的元素。 */
export function withClass(node: SkeletonNode, name: string): SkeletonNode[] {
  return elements(node).filter((el) => hasClass(el, name));
}

/** 子树里第一个「条件恰好等于 expected」的加载分支。 */
export function findLoadingBranch(node: SkeletonNode, expected: string): SkeletonNode | undefined {
  return elements(node).find((el) => [directive(el, "if"), directive(el, "else-if")].some((d) => d?.exp?.content === expected));
}

/**
 * 断言「加载中」分支存在，且条件与预期一字不差。
 * 不用子串匹配：`false && loading` 这类被摘掉的写法也必须拦下来。
 */
export function assertLoadingBranch(node: SkeletonNode, expected: string, label: string): SkeletonNode {
  const branch = findLoadingBranch(node, expected);
  assert.ok(branch, `${label}：找不到条件为 "${expected}" 的骨架分支（骨架被删或被别的条件挡住时首屏不会出现）`);
  return branch!;
}
