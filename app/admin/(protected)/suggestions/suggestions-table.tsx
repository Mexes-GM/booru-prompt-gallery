'use client'

import { useState } from "react"
import { useRouter, useSearchParams } from "next/navigation"
import { TagSuggestion, approveSuggestion, rejectSuggestion } from "@/app/actions/admin"
import { isTagCategory } from "@/lib/tag-taxonomy"
import { categoryLabel, subcategoryLabel } from "@/lib/i18n/tag-labels"
import { actionMessage } from "@/lib/i18n/action-message"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card"
import { useToast } from "@/hooks/use-toast"
import { toastError } from "@/lib/toast-error"
import { tCurrent, useI18n } from "@/lib/i18n/use-i18n"
import { Check, X, Filter, Loader2 } from "lucide-react"

interface SuggestionsTableProps {
  initialSuggestions: TagSuggestion[]
  totalCount: number
  currentPage: number
  totalPages: number
}

export function SuggestionsTable({ 
  initialSuggestions, 
  totalCount,
  currentPage,
  totalPages
}: SuggestionsTableProps) {
  useI18n()
  const router = useRouter()
  const searchParams = useSearchParams()
  const { toast } = useToast()
  
  const [isProcessing, setIsProcessing] = useState<string | null>(null)
  
  const handleAction = async (type: 'approve' | 'reject', id: string) => {
    setIsProcessing(id)
    try {
      if (type === 'approve') {
        await approveSuggestion(id)
        toast({ title: tCurrent("admin.suggestions.approvedToast"), description: tCurrent("admin.suggestions.approvedBody") })
      } else {
        await rejectSuggestion(id)
        toast({ title: tCurrent("admin.suggestions.rejectedToast"), description: tCurrent("admin.suggestions.rejectedBody") })
      }
      router.refresh()
    } catch (error) {
      toastError({
        title: tCurrent("admin.suggestions.error"),
        description: actionMessage(error instanceof Error ? error.message : null, "admin.suggestions.errorBody"),
        errorSource: "admin_suggestion_update",
      })
    } finally {
      setIsProcessing(null)
    }
  }

  const updateFilter = (key: string, value: string) => {
    const params = new URLSearchParams(searchParams.toString())
    if (value && value !== 'all') {
      params.set(key, value)
    } else {
      params.delete(key)
    }
    params.set('page', '1')
    router.push(`?${params.toString()}`)
  }

  const goToPage = (page: number) => {
    const params = new URLSearchParams(searchParams.toString())
    params.set('page', page.toString())
    router.push(`?${params.toString()}`)
  }

  const statusFilter = searchParams.get('status') || 'pending'

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="pb-3">
          <div className="flex items-center justify-between">
            <CardTitle>{tCurrent("admin.suggestions.heading", { count: totalCount })}</CardTitle>
            <div className="flex gap-2">
              <Select 
                value={statusFilter} 
                onValueChange={(val) => updateFilter('status', val)}
              >
                <SelectTrigger className="w-[180px]">
                  <Filter className="w-4 h-4 mr-2" />
                  <SelectValue placeholder={tCurrent("admin.suggestions.status")} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="pending">{tCurrent("admin.suggestions.pending")}</SelectItem>
                  <SelectItem value="approved">{tCurrent("admin.suggestions.approved")}</SelectItem>
                  <SelectItem value="rejected">{tCurrent("admin.suggestions.rejected")}</SelectItem>
                  <SelectItem value="all">{tCurrent("admin.suggestions.allStatus")}</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <CardDescription>{tCurrent("admin.suggestions.manageDesc")}</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{tCurrent("admin.suggestions.tagName")}</TableHead>
                  <TableHead>{tCurrent("admin.suggestions.currentCategory")}</TableHead>
                  <TableHead>{tCurrent("admin.suggestions.suggestedCategory")}</TableHead>
                  <TableHead>{tCurrent("admin.suggestions.status")}</TableHead>
                  <TableHead>{tCurrent("admin.suggestions.date")}</TableHead>
                  <TableHead className="text-right">{tCurrent("admin.suggestions.actions")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {initialSuggestions.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={6} className="text-center h-24 text-muted-foreground">
                      {tCurrent("admin.suggestions.none")}
                    </TableCell>
                  </TableRow>
                ) : (
                  initialSuggestions.map((suggestion) => (
                    <TableRow key={suggestion.id}>
                      <TableCell className="font-medium">
                        {suggestion.tags?.name || tCurrent("admin.suggestions.unknownTag")}
                      </TableCell>
                      <TableCell>
                        <Badge variant="outline">{isTagCategory(suggestion.current_category) ? categoryLabel(suggestion.current_category) : suggestion.current_category}</Badge>
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-col gap-1 items-start">
                          <Badge variant={suggestion.suggested_category === suggestion.current_category ? "outline" : "secondary"} className="bg-info-soft text-info-text hover:bg-info/25">
                            {isTagCategory(suggestion.suggested_category) ? categoryLabel(suggestion.suggested_category) : suggestion.suggested_category}
                          </Badge>
                          {suggestion.suggested_subcategory && (
                            <span className="text-[11px] text-muted-foreground font-mono">
                              › {subcategoryLabel(suggestion.suggested_subcategory)}
                            </span>
                          )}
                        </div>
                      </TableCell>
                      <TableCell>
                        <Badge 
                          variant={
                            suggestion.status === 'approved' ? 'default' : 
                            suggestion.status === 'rejected' ? 'destructive' : 'outline'
                          }
                          className={suggestion.status === 'approved' ? 'bg-success hover:bg-success/90 text-success-foreground' : ''}
                        >
                          {tCurrent(
                            suggestion.status === "approved"
                              ? "admin.suggestions.approved"
                              : suggestion.status === "rejected"
                                ? "admin.suggestions.rejected"
                                : "admin.suggestions.pending",
                          )}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-muted-foreground text-sm">
                        {new Date(suggestion.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}
                      </TableCell>
                      <TableCell className="text-right">
                        {suggestion.status === 'pending' && (
                          <div className="flex justify-end gap-2">
                            <Button 
                              size="sm" 
                              variant="outline" 
                              className="h-8 w-8 p-0 text-success-text border-success-border hover:bg-success-soft hover:text-success-text"
                              onClick={() => handleAction('approve', suggestion.id)}
                              disabled={!!isProcessing}
                            >
                              <Check className="h-4 w-4" />
                            </Button>
                            <Button 
                              size="sm" 
                              variant="outline" 
                              className="h-8 w-8 p-0 text-destructive-text border-destructive-border hover:bg-destructive-soft hover:text-destructive-text"
                              onClick={() => handleAction('reject', suggestion.id)}
                              disabled={!!isProcessing}
                            >
                              <X className="h-4 w-4" />
                            </Button>
                          </div>
                        )}
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
          
          {totalPages > 1 && (
             <div className="flex items-center justify-end space-x-2 py-4">
              <Button
                variant="outline"
                size="sm"
                onClick={() => goToPage(currentPage - 1)}
                disabled={currentPage <= 1}
              >
                {tCurrent("admin.suggestions.previous")}
              </Button>
              <div className="text-sm text-muted-foreground">
                {tCurrent("admin.suggestions.page", {
                  page: currentPage,
                  total: totalPages,
                })}
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={() => goToPage(currentPage + 1)}
                disabled={currentPage >= totalPages}
              >
                {tCurrent("admin.suggestions.next")}
              </Button>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
