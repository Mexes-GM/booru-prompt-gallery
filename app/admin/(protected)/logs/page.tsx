import { Suspense } from "react"
import { getAILogs } from "@/app/actions/admin"
import { Loader2 } from "lucide-react"
import { AdminLogsContent } from "@/components/admin/admin-logs-content"

export const metadata = {
  title: "AI Logs | Admin",
}

export default async function AdminLogsPage(props: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>
}) {
  const searchParams = await props.searchParams
  const page = Number(searchParams.page) || 1
  const { data, count, totalPages } = await getAILogs(page, 50)

  return (
    <Suspense fallback={<div className="flex justify-center p-8"><Loader2 className="h-8 w-8 animate-spin" /></div>}>
      <AdminLogsContent logs={data} count={count} page={page} totalPages={totalPages} />
    </Suspense>
  )
}
