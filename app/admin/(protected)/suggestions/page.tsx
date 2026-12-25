
import { Suspense } from "react"
import { getSuggestions } from "@/app/actions/admin"
import { SuggestionsTable } from "./suggestions-table"
import { Loader2 } from "lucide-react"
import { SuggestionsHeader } from "@/components/admin/suggestions-header"

export const metadata = {
  title: "Tag Suggestions | Admin",
}

export default async function AdminSuggestionsPage(props: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>
}) {
  const searchParams = await props.searchParams
  const page = Number(searchParams.page) || 1
  const status = typeof searchParams.status === 'string' ? searchParams.status : 'pending'
  const currentCategory = typeof searchParams.currentCategory === 'string' ? searchParams.currentCategory : undefined
  const suggestedCategory = typeof searchParams.suggestedCategory === 'string' ? searchParams.suggestedCategory : undefined

  const { data, count, totalPages } = await getSuggestions(page, 20, {
    status,
    currentCategory,
    suggestedCategory
  })

  return (
    <div className="container mx-auto py-6">
      <SuggestionsHeader />
      
      <Suspense fallback={<div className="flex justify-center p-8"><Loader2 className="h-8 w-8 animate-spin" /></div>}>
        <SuggestionsTable 
          initialSuggestions={data} 
          totalCount={count}
          currentPage={page}
          totalPages={totalPages}
        />
      </Suspense>
    </div>
  )
}
