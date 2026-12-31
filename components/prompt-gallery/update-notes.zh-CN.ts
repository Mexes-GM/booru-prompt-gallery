import type { LocalizedNotes } from "./localized-update-notes"

/** Chinese release notes: see LocalizedNotes for how they line up with RELEASES. */
export const UPDATE_NOTES_ZH_CN: LocalizedNotes = {
  "10.21.0": [
    {
      kind: "new",
      title: "没有名字的角色也能做 Pack",
      body: "Pack 不再需要角色标签。描述你自己的角色，或粘贴你配合参考图或 LoRA 使用的提示词，服装、姿势和地点就会像其他 Pack一样来自真实的帖子。",
    },
    {
      kind: "new",
      title: "选择提示词中要变化的部分",
      body: "从提示词开始时，你现在可以看到它是如何被读取的，并选择服装、姿势和地点是保持不变还是变化。之后也可以在 Pack 中更改。",
    },
    {
      kind: "improved",
      title: "更能读懂你的提示词",
      body: "像“silver breastplate armor”这样不是标签的描述，现在会放到正确的行，而不是“风格”。普通句子也可以。",
    },
    {
      kind: "fixed",
      title: "性别和种族正确",
      body: "没有名字的男性角色不会再变成女孩，Pack 也不会再带入原帖角色的动物特征，例如“wolf girl”。",
    },
  ],
  "10.20.3": [
    {
      kind: "improved",
      title: "大量收藏加载更快",
      body: "如果你的收藏超过一千个，完整列表现在会更早显示出来。",
    },
    {
      kind: "improved",
      title: "搜索更快开始",
      body: "在 Danbooru、Gelbooru 或 Rule34 上进行新的搜索或更改筛选时，不再需要额外等待一秒，除非你刚刚进行过另一次搜索。",
    },
    {
      kind: "improved",
      title: "批量设置更流畅",
      body: "更改批量中的选项时，重新计算场景不会再让页面卡住。",
    },
    {
      kind: "improved",
      title: "提示词历史打开更快",
      body: "在扩展面板中，较长的提示词历史打开和响应都更快。",
    },
  ],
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
}
