import type { LocalizedNotes } from "./localized-update-notes"

/** Chinese release notes: see LocalizedNotes for how they line up with RELEASES. */
export const UPDATE_NOTES_ZH_CN: LocalizedNotes = {
  "10.20.2": [
    {
      kind: "fixed",
      title: "导入图片时读取正确的提示词",
      body: "“导入并清洗”有时会填入图片的负面提示词而不是提示词，例如部分 ComfyUI 图片。现在会选取正确的提示词，也能读取以前读不到的含日文等非拉丁文字的提示词。",
    },
  ],
  "10.20.1": [
    {
      kind: "improved",
      title: "更容易选择语言",
      body: "如果网站支持你的浏览器语言，现在会在屏幕中央询问，而不是在角落里提示。",
    },
  ],
  "10.20.0": [
    {
      kind: "new",
      title: "日语和俄语界面",
      body: "除西班牙语和简体中文外，画廊现在还提供日语和俄语界面。在右上角的地球图标菜单中选择语言即可。",
    },
    {
      kind: "improved",
      title: "以你的语言打开",
      body: "首次访问时，如果网站支持你的浏览器语言，就会直接以该语言打开。如果你之前一直使用英文界面，网站会询问一次是否切换。",
    },
  ],
  "10.19.0": [
    {
      kind: "new",
      title: "西班牙语和中文界面",
      body: "画廊现在提供西班牙语和简体中文界面。在右上角的地球图标菜单中选择语言即可。标签和提示词仍为英文，因为图站和图像模型使用的就是英文。",
    },
    {
      kind: "improved",
      title: "更清晰的搜索错误提示",
      body: "搜索失败时，提示会用简单的话说明原因，例如图站响应缓慢、正在限制请求或无法连接。",
    },
  ],
  "10.18.0": [
    {
      kind: "new",
      title: "自定义角色列表",
      body: "批量中的随机角色现在可以来自你自己创建的列表。在「人物」里打开「随机角色」，选择「我的列表」，按名称添加角色，或用逗号分隔一次粘贴多个。每条提示词会随机使用其中一位角色。你可以保存多个列表，并随时编辑。",
    },
  ],
}
