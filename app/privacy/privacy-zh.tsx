import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import Link from "next/link"

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <Card className="glass-effect">
      <CardHeader><CardTitle>{title}</CardTitle></CardHeader>
      <CardContent className="space-y-4">{children}</CardContent>
    </Card>
  )
}

export function PrivacyZh() {
  return (
    <main className="container mx-auto px-4 py-8 max-w-4xl">
      <h1 className="text-3xl font-bold mb-2">隐私政策</h1>
      <p className="text-muted-foreground mb-6">最后更新：2026 年 7 月 11 日</p>
      <div className="grid gap-6">
        <Section title="1. 概述">
          <p>Booru Prompt Gallery（“本应用”）是一款用于浏览 Booru 风格图站并将标签转换为整洁提示词的工具。本应用遵循<strong>数据最小化</strong>原则：几乎所有功能都无需账号即可使用，大部分数据也不会离开你的浏览器。</p>
          <p>本页说明会存储哪些数据、数据位于何处，以及涉及哪些第三方服务。</p>
        </Section>
        <Section title="2. 存储在设备上的数据">
          <p>默认情况下，本应用会把所有内容保存在浏览器的<strong>本地存储</strong>中，无需账号，也不会发送到我们的服务器：</p>
          <ul className="list-disc pl-5 space-y-2 text-muted-foreground">
            <li>收藏（未登录时）</li><li>复制历史和最近标签</li><li>预设、黑名单、标签权重和内容筛选偏好</li><li>界面设置，例如图站选择、卡片大小和已关闭的公告</li>
          </ul>
          <p>你可以随时清除该网站的浏览器数据来删除全部本地内容。</p>
        </Section>
        <Section title="3. 账号与云同步（可选）">
          <p>登录完全可选，只用于<strong>在设备之间同步收藏和偏好设置</strong>。登录使用发送到邮箱的无密码<strong>魔法链接</strong>，因此我们不会处理或保存密码。</p>
          <p><strong>收集的内容：</strong>仅收集<strong>邮箱地址</strong>，作为将账号与同步收藏及设置关联的唯一标识。我们不会将其用于营销，也不会出售或分享。</p>
          <p><strong>存储位置：</strong>账号和同步数据保存在作为数据处理方的 <strong>Supabase</strong>（托管 PostgreSQL 服务）中。详情请参阅 Supabase 的隐私政策。</p>
        </Section>
        <Section title="4. 分析与产品使用情况">
          <p>我们使用分析服务了解应用的使用方式并确定开发优先级，<strong>不会</strong>出售这些数据、用于广告或在其他网站追踪你。</p>
          <p><strong>PostHog（产品分析）：</strong>我们会记录特定的应用内行为事件。PostHog 会在浏览器本地存储一个匿名会话标识符（不是跟踪 Cookie）。记录的事件包括：</p>
          <ul className="list-disc pl-5 space-y-1 text-muted-foreground">
            <li>执行搜索（查询长度、图站、是否随机，<em>不记录</em>搜索文本）</li>
            <li>复制提示词（是否为 AI 转换文本、原始标签格式和来源图站，<em>不记录</em>提示词内容）</li>
            <li>按类别复制标签（例如“外观”“服装”，<em>不记录</em>标签文本）</li>
            <li>下载图像（仅来源图站）</li>
            <li>AI 标签转换开始与完成（服务商名称、成功/失败，<em>不记录</em>标签）</li>
            <li>使用 Merge、Variant、Teach、Dynamic 功能（<em>不记录任何内容</em>）</li>
            <li>添加或移除收藏（<em>不记录帖子 ID 或内容，只记录发生了该操作</em>）</li>
            <li>提交反馈（只记录类型：问题/建议/其他，<em>不记录</em>消息内容）</li>
            <li>切换生成设置（设置名称及新的开关值）</li>
            <li>更改背景选项（所选模式）、使用导入（方式及文件类型）</li>
            <li>更改内容筛选、图站，或完成登录（不向 PostHog 发送邮箱或身份）</li>
          </ul>
          <p>未登录时，上述数据完全匿名，无法关联到你本人。登录后，遥测数据会与随机 UUID 形式的匿名账号 ID 关联，以便排查问题；邮箱地址<em>绝不会</em>发送给 PostHog。</p>
          <p>PostHog 由 PostHog, Inc. 运营，其隐私政策说明了数据处理方式。</p>
          <p><strong>会话回放：</strong>我们可能记录匿名化的界面操作回放（点击、滚动、布局）以排查界面问题。所有图像都会被阻止捕获；页面中的提示词、标签、搜索内容和输入框都会替换为相同尺寸的遮挡占位符，不会发送给 PostHog。录制页面 URL 中的搜索查询也会在捕获前移除。</p>
        </Section>
        <Section title="5. 错误追踪">
          <p>为诊断崩溃，我们使用 PostHog 的<strong>错误追踪</strong>。只有在实际发生错误时才会传输错误、堆栈和设备/浏览器基础信息。正常使用时，我们不会发送你的提示词、收藏或浏览内容。</p>
        </Section>
        <Section title="6. 第三方 Booru 图站">
          <p>图像和标签来自外部图站（Danbooru、Gelbooru、e621、Floofgens、Aibooru、Rule34）。浏览时，对这些图站的请求（有时经由我们的图像代理）可能按正常网络请求流程向对方暴露你的 IP 地址。我们无法控制其数据处理方式，建议查阅所使用图站的隐私政策。</p>
        </Section>
        <Section title="7. Cookie 与本地存储">
          <p>我们不使用广告或跨站跟踪 Cookie，只使用必要的功能性 Cookie 和本地存储来：</p>
          <ul className="list-disc pl-5 space-y-2 text-muted-foreground"><li>保持登录状态和安全会话。</li><li>在本地保存你的偏好和收藏。</li><li>保存 PostHog 产品分析使用的匿名会话标识符。</li></ul>
        </Section>
        <Section title="8. 数据保留与你的权利">
          <p>本地数据会保留到你主动清除。账号数据会在账号存在期间保留。你有权访问、更正或删除自己的数据。</p>
          <p>你可以从账号菜单选择“导出我的数据”下载我们保存的数据 JSON，或选择“删除账号”永久删除账号记录、收藏、文件夹、已保存画师和同步设置。退出登录会从当前浏览器移除同步偏好。用于防滥用的 IP 地址会在 7 天后删除（速率限制）或 90 天后删除（标签建议）。</p>
          <p>PostHog 会尊重浏览器的“请勿追踪”信号。你也可以使用内容拦截器阻止分析脚本，应用仍可正常使用。清除本站本地存储也会重置匿名 PostHog 会话标识符。</p>
        </Section>
        <Section title="9. 年龄限制与成人内容">
          <p>部分受支持的图站包含露骨或成人（NSFW）内容。本应用面向成年人；你必须达到所在司法辖区的法定年龄（至少 18 岁）才能查看此类内容。适用时默认启用内容筛选器，但你需对主动显示的内容负责。</p>
        </Section>
        <Section title="10. 变更与联系">
          <p>我们可能更新本政策，重大变更会反映在上方“最后更新”日期中。另请参阅我们的 <Link href="/terms" className="underline hover:text-primary-text">服务条款</Link>。</p>
          <p>如对本政策或数据处理有疑问，请通过应用内<strong>反馈</strong>工具联系我们。</p>
        </Section>
      </div>
    </main>
  )
}
