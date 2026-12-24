import { requireActorUserId } from "../../utils/auth";
import { TEMPLATE_FILE_NAME, inspectWorkflowTemplate, targetTemplatePath } from "../../utils/comfy-workflow-template";

/**
 * 读当前生效的本机工作流模板。
 *
 * 只给「正在用的那一份」：环境变量指到别处时，数据目录里就算还躺着旧文件也不回显 ——
 * 否则页面上看到的和引擎实际提交的不是同一份，排查会绕远路。
 * 明确区分 missing / valid / invalid 三种状态，避免文件存在但内容损坏时页面误判为可用。
 */
export default defineEventHandler(async (event) => {
  await requireActorUserId(event);
  const status = await inspectWorkflowTemplate();
  const source = process.env.COMFYUI_TEMPLATE_PATH?.trim() ? "env" : "data";
  if (status.state === "missing") {
    return {
      exists: false,
      valid: false,
      state: "missing" as const,
      reason: null,
      fileName: TEMPLATE_FILE_NAME,
      source,
      path: targetTemplatePath(),
      updatedAt: null,
      bytes: 0,
      template: null,
    };
  }
  if (status.state === "invalid") {
    return {
      exists: true,
      valid: false,
      state: "invalid" as const,
      reason: status.reason,
      fileName: TEMPLATE_FILE_NAME,
      source,
      path: status.path,
      updatedAt: null,
      bytes: 0,
      template: null,
    };
  }
  return {
    exists: true,
    valid: true,
    state: "valid" as const,
    reason: null,
    fileName: TEMPLATE_FILE_NAME,
    source,
    path: status.loaded.path,
    updatedAt: status.loaded.updatedAt,
    bytes: status.loaded.bytes,
    template: status.loaded.template,
  };
});
