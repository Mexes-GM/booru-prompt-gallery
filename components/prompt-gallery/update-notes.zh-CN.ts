import type { NoteKind } from "./update-notes"

export type LocalizedNote = { kind: NoteKind; title: string; body: string }

/**
 * Chinese translations of the release notes, keyed by version. Note order matches
 * `RELEASES` in update-notes.ts; a version missing here falls back to English.
 */
export const UPDATE_NOTES_ZH_CN: Record<string, LocalizedNote[]> = {
  "10.18.1": [
    {
      kind: "new",
      title: "简体中文界面",
      body: "画廊、卡片、筛选器、设置、收藏、批量模式、ComfyUI 和扩展现在都可以通过语言菜单切换到简体中文。你可以随时选择 English 或简体中文，更新说明也会跟随所选语言。",
    },
    {
      kind: "improved",
      title: "更清晰的搜索错误提示",
      body: "搜索失败时现在会显示简短的本地化页面内 toast，而不是开发错误浮层；图站认证失败也会明确提示需要配置 API 凭据。",
    },
  ],
  "10.18.0": [
    {
      kind: "new",
      title: "自定义角色列表",
      body: "批量中的随机角色现在可以来自你自己创建的列表。在「人物」里打开「随机角色」，选择「我的列表」，按名称添加角色，或用逗号分隔一次粘贴多个。每条提示词会随机使用其中一位角色。你可以保存多个列表，并随时编辑。",
    },
  ],
  "10.17.0": [
    {
      kind: "new",
      title: "批量中的详细背景",
      body: "现在每条场景提示词都会得到一个与场景相配的地点、光线和氛围，而不再只是纯色背景。自带地点的场景会保留该地点并配上合适的光线；成人场景只会发生在私密或僻静的地点。若想保留每个场景原有的背景，请在地点旁选择「原始背景」。",
    },
    {
      kind: "new",
      title: "重复通用标签",
      body: "「自定义提示词」新增了一个开关，会把通用标签放在具体的服装和发型标签之前，例如 skirt、black skirt。部分模型（如 Anima）更擅长理解这种更密集的提示词。",
    },
    {
      kind: "improved",
      title: "更干净的批量提示词",
      body: "场景提示词会剔除图像模型容易画坏的细节：杯子、手机之类的小物件，双手合十，全身镜头里的耳环和戒指，以及单人提示词中未经要求出现的双人成人内容。高画幅里的站立全身镜头会改为七分身镜头（cowboy shot），避免人物被压扁。",
    },
    {
      kind: "fixed",
      title: "角色穿上自己的服装",
      body: "选择「常服」时，许多热门角色过去会沿用场景里的衣服，因为站点不知道他们的固定服装。现在有更多角色补上了常服，随机角色的批量生成也会等新角色的服装确定后再生成提示词。随机抽取也不会再把角色的某个造型或同伴误当成另一位角色。",
    },
    {
      kind: "fixed",
      title: "存疑与露骨内容的批量",
      body: "当角色穿默认服装或你挑选的服装时，每条提示词现在都会保留场景本身的内容，姿势和衣服不再互相矛盾。站点没有把同伴计入人数的场景，现在会归到正确的「人数」选项下，而不再以「独自一人」出现却残留同伴的标签。",
    },
  ],
  "10.16.1": [
    {
      kind: "fixed",
      title: "句子式提示词中的标签规则",
      body: "应用 girl 到 woman 这类规则后，句子式提示词现在会写成 “a woman”。以前它会写成 “a figure”，再在末尾把 1woman 当作额外细节列出。随机服装在这些提示词上也恢复正常了。",
    },
  ],
  "10.16.0": [
    {
      kind: "new",
      title: "工作流与 ComfyUI 保持同步",
      body: "在 ComfyUI 中保存工作流后，画廊会自动获取变更，并提供撤销和简短的变更列表。你的节点选择会保留下来。更新 ComfyUI 里的 Booru Prompt Gallery 节点即可启用；如果节点较旧，「快速设置」会显示「ComfyUI 中已更改」，点一下就能同步进来。",
    },
    {
      kind: "new",
      title: "发送按钮旁的快速设置",
      body: "ComfyUI 按钮旁的滑块按钮可以修改下一次发送的 LoRA 强度、模型、步数、CFG、采样器、调度器、种子和负面提示词，而不会改动工作流。「每次发送的图像数」最多可一次生成 8 张图，每张使用独立种子。工作流更新时你的数值会保留，也可以保存为预设。",
    },
    {
      kind: "improved",
      title: "更快的 ComfyUI 检查",
      body: "Ctrl+Shift+Enter 可以再次发送上一条提示词。全尺寸图像会显示「运行参数」，即 ComfyUI 实际使用的设置。「快速设置」会在工作流所需的模型或 LoRA 缺失时发出提醒，并指出 ComfyUI 报错停在了哪个设置上。",
    },
  ],
}
