/**
 * 危险操作的确认框。
 *
 * 统一解决两件事，不改 Element Plus 的全局默认行为（普通确认仍是原样）：
 *   1. 初始焦点落在「安全操作」（取消 / 保留 / 不移除）上，而不是玫粉色确认键 ——
 *      连按两次回车不该把东西删掉。
 *   2. 确认键用实底危险色，和普通主按钮区分开。
 *
 * `autofocus: false` 只是让 Element 别聚焦确认键（它会退到弹窗容器），
 * 真正把焦点放到取消键靠 `focusCancel()`：弹窗是异步挂载的，用 rAF 等到按钮出现。
 * 每个弹窗带唯一标记类，并发打开两个确认框时也不会抢错焦点。
 */
import { ElMessageBox } from "element-plus";

const SAFE_ACTION_CLASS = "yl-danger-confirm-cancel";

export type DangerConfirmInput = {
  title: string;
  message: string;
  /** 确认键文案，写清动作（删除 / 永久删除条目 / 回收并重新入队…） */
  confirmText: string;
  /** 安全操作文案，默认「取消」；任务取消用「保留任务」这类更具体的说法 */
  cancelText?: string;
};

/** 危险确认框的选项；单独导出便于用单测守住「不自动聚焦确认键」这条。 */
export function dangerConfirmOptions(input: DangerConfirmInput) {
  return {
    confirmButtonText: input.confirmText,
    cancelButtonText: input.cancelText ?? "取消",
    cancelButtonClass: SAFE_ACTION_CLASS,
    type: "warning" as const,
    /** 实底危险色；样式在 main.css 的 message-box 一节 */
    confirmButtonClass: "is-danger-confirm",
    /** 点遮罩关闭容易误触，危险操作要求明确选择 */
    closeOnClickModal: false,
    closeOnPressEscape: true,
    /** 取消与关闭都按「没做事」处理，调用方只需要 true / false */
    distinguishCancelAndClose: true,
    /** 不自动聚焦确认键 */
    autofocus: false,
  };
}

export const SAFE_ACTION_SELECTOR = `button.${SAFE_ACTION_CLASS}`;

let boxSequence = 0;

function focusSafeAction(marker: string) {
  if (typeof document === "undefined") return;
  let frames = 0;
  let frame: number;
  const attempt = () => {
    const box = document.querySelector(`.el-message-box.${marker}`);
    const button = box?.querySelector<HTMLElement>(SAFE_ACTION_SELECTOR);
    if (button) {
      button.focus({ preventScroll: true });
      return;
    }
    // 弹窗还要经过一次过渡才进 DOM；最多等约 30 帧，等不到就保持 Element 的默认行为。
    if (frames++ < 30) frame = requestAnimationFrame(attempt);
  };
  frame = requestAnimationFrame(attempt);
  return () => cancelAnimationFrame(frame);
}

/**
 * 打开危险确认框。确认返回 true，取消 / Esc / 关闭返回 false —— 不抛异常，
 * 调用方不用再包一层 try/catch。
 */
export async function confirmDanger(input: DangerConfirmInput): Promise<boolean> {
  const marker = `yl-danger-confirm-${++boxSequence}`;
  const answer = ElMessageBox.confirm(input.message, input.title, {
    ...dangerConfirmOptions(input),
    customClass: `yl-danger-confirm ${marker}`,
  }).then(() => true).catch(() => false);
  const stopFocusing = focusSafeAction(marker);
  return answer.finally(stopFocusing);
}
