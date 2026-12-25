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

export function TermsZh() {
  return (
    <main className="container mx-auto px-4 py-8 max-w-4xl">
      <h1 className="text-3xl font-bold mb-2">服务条款</h1>
      <p className="text-muted-foreground mb-6">最后更新：2026 年 9 月 28 日</p>
      <div className="grid gap-6">
        <Section title="1. 接受条款">
          <p>访问或使用 Booru Prompt Gallery（“本应用”），即表示你同意本服务条款及我们的 <Link href="/privacy" className="underline hover:text-primary-text">隐私政策</Link>。如不同意，请勿使用本应用。</p>
        </Section>
        <Section title="2. 应用说明">
          <p>本应用是一款免费工具，从第三方 Booru 风格图站获取图像和标签，并将其整理为供 AI 艺术工具使用的文本提示词。本应用本身不托管图像内容；图像和标签由各自图站提供。</p>
        </Section>
        <Section title="3. 资格与成人内容">
          <p>部分受支持的图站（包括 Rule34、e621 和 Floofgens）包含露骨或成人（NSFW）内容。你必须达到所在司法辖区的法定年龄（至少 18 岁）才能查看此类内容。你需独自负责内容筛选器的开关以及选择显示的内容。</p>
        </Section>
        <Section title="4. 可接受使用">
          <p>你同意不会：</p>
          <ul className="list-disc pl-5 space-y-2 text-muted-foreground">
            <li>将本应用用于违法目的或违反适用法律。</li><li>滥用、过载、抓取或规避本应用及第三方 API 的速率限制。</li><li>试图破坏服务、为恶意目的进行逆向工程或未经授权访问服务。</li><li>使用本应用访问或生成在你所在司法辖区违法的内容。</li>
          </ul>
          <p>如服务遭滥用或使用行为威胁应用或图站的稳定性，我们可能限制或暂停访问。</p>
        </Section>
        <Section title="5. 第三方图站及其内容">
          <p>应用中显示的每张图像、标签、分级和元数据均由独立第三方图站通过公开 API 提供。Booru Prompt Gallery 与这些图站无关联，也未获其认可或赞助，无法控制其发布的内容。</p>
          <ul className="list-disc pl-5 space-y-2 text-muted-foreground">
            <li><strong>不作审查或背书：</strong>我们不创建、上传、预先筛选、审核或认可第三方内容。</li>
            <li><strong>内容可能令人不适：</strong>第三方内容可能具有冒犯性、露骨、不准确、侵权或其他不当内容，你需自行承担访问风险。</li>
            <li><strong>分级和标签可能有误：</strong>内容筛选依赖图站及其用户提供的分级和标签，可能缺失或错误，因此无法保证成人内容绝不出现。</li>
            <li><strong>仅作技术中转：</strong>应用为性能和兼容性代理或临时缓存图像/API 响应时，不会检查或修改内容。</li>
            <li><strong>图站可用性：</strong>图站可能随时更改、限流、限制或停止 API，我们不对其故障、数据丢失或变更负责。</li>
            <li><strong>外部链接：</strong>图站或原始来源链接仅为方便提供，访问后适用对应网站自己的条款和隐私政策。</li>
          </ul>
          <p>有关第三方内容（包括版权或下架请求）的任何主张应直接向托管内容的图站提出。如通过反馈工具向我们报告内容，我们可自行决定在应用中隐藏它，但从来源移除仍由图站负责。</p>
        </Section>
        <Section title="6. 知识产权与生成的提示词">
          <p>所有图像、标签和元数据均属于各自所有者及图站，并适用相应条款。本应用不对第三方内容主张所有权。你生成的提示词由你使用，但你需要对使用方式以及遵守所使用 AI 模型或平台条款负责。</p>
        </Section>
        <Section title="7. 账号">
          <p>账号为可选功能，仅用于同步收藏和偏好。你需负责维护账号邮箱的访问权限，并可随时通过应用内反馈工具申请删除账号。</p>
        </Section>
        <Section title="8. 免责声明">
          <p>本应用按<strong>“现状”</strong>和<strong>“现有可用”</strong>提供，不作任何明示或暗示保证。我们不保证服务不中断、无错误，也不保证任何第三方图站持续可用。任何图站或功能都可能随时变更或移除。</p>
        </Section>
        <Section title="9. 责任限制">
          <p>在法律允许的最大范围内，Booru Prompt Gallery 及其创作者不对因使用本应用或第三方图站内容而产生的任何间接、附带或后果性损害承担责任。本应用免费提供，因此直接责任也以法律允许的最大范围为限。</p>
          <p>我们不对第三方图站提供的任何内容、分级、标签或元数据负责，也不对因查看、下载、分享或依赖这些内容造成的损失或损害负责。</p>
        </Section>
        <Section title="10. 赔偿">
          <p>你同意就因使用本应用、第三方内容或生成的提示词，或因违反本条款或任何图站条款而产生的索赔、损害和费用（包括合理律师费），对 Booru Prompt Gallery 及其创作者进行赔偿并使其免受损害。</p>
        </Section>
        <Section title="11. 条款变更">
          <p>我们可能不时更新本条款，重大变更会反映在上方“最后更新”日期中。变更后继续使用本应用即表示接受修订后的条款。</p>
        </Section>
        <Section title="12. 联系">
          <p>如对本条款有疑问，请通过应用内<strong>反馈</strong>工具联系我们。</p>
        </Section>
      </div>
    </main>
  )
}
