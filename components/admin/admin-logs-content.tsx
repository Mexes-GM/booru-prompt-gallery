"use client"

import { CheckCircle, AlertCircle, Bot } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { ClientFormattedDate } from "@/components/ui/client-formatted-date"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Pagination, PaginationContent, PaginationItem, PaginationLink, PaginationNext, PaginationPrevious } from "@/components/ui/pagination"
import { tCurrent, useI18n } from "@/lib/i18n/use-i18n"

export function AdminLogsContent({ logs, count, page, totalPages }: { logs: any[]; count: number; page: number; totalPages: number }) {
  useI18n()
  return (
    <div className="container mx-auto py-6">
      <div className="mb-6 flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold tracking-tight flex items-center gap-2">
            <Bot className="h-8 w-8 text-info-text" /> {tCurrent("admin.logs.title")}
          </h1>
          <p className="text-muted-foreground">{tCurrent("admin.logs.description")}</p>
        </div>
        <div className="text-sm text-muted-foreground">{tCurrent("admin.logs.total", { count })}</div>
      </div>
      <Card>
        <CardHeader className="px-6 py-4 border-b bg-muted/20"><CardTitle className="text-base">{tCurrent("admin.logs.eventLog")}</CardTitle></CardHeader>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{tCurrent("admin.logs.time")}</TableHead>
                <TableHead>{tCurrent("admin.logs.tag")}</TableHead>
                <TableHead>{tCurrent("admin.logs.userSuggestion")}</TableHead>
                <TableHead>{tCurrent("admin.logs.aiDecision")}</TableHead>
                <TableHead>{tCurrent("admin.logs.model")}</TableHead>
                <TableHead>{tCurrent("admin.logs.action")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {logs.length === 0 ? (
                <TableRow><TableCell colSpan={6} className="h-24 text-center">{tCurrent("admin.logs.empty")}</TableCell></TableRow>
              ) : logs.map((log: any) => (
                <TableRow key={log.id}>
                  <TableCell className="whitespace-nowrap text-xs text-muted-foreground"><ClientFormattedDate timestamp={log.created_at} /></TableCell>
                  <TableCell className="font-medium">{log.tag_name}</TableCell>
                  <TableCell><Badge variant="outline">{log.suggested_category}</Badge></TableCell>
                  <TableCell>
                    <div className="flex flex-col gap-1">
                      <span className="font-semibold text-xs text-info-text">{log.ai_prediction}</span>
                      {log.confidence && log.confidence !== "low" && (
                        <span className="text-[10px] text-muted-foreground">{tCurrent("admin.logs.confidence", { level: log.confidence })}</span>
                      )}
                    </div>
                  </TableCell>
                  <TableCell className="text-xs text-muted-foreground truncate max-w-[150px]" title={log.model_used}>
                    {log.model_used?.split("/").pop() || tCurrent("admin.logs.unknown")}
                  </TableCell>
                  <TableCell>
                    {log.action_taken === "auto_approved" ? (
                      <Badge className="bg-success hover:bg-success/90 text-success-foreground flex w-fit items-center gap-1"><CheckCircle className="h-3 w-3" /> {tCurrent("admin.logs.autoApproved")}</Badge>
                    ) : (
                      <Badge variant="secondary" className="flex w-fit items-center gap-1"><AlertCircle className="h-3 w-3" /> {tCurrent("admin.logs.queued")}</Badge>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
      {totalPages > 1 && (
        <div className="mt-4">
          <Pagination>
            <PaginationContent>
              {page > 1 && <PaginationItem><PaginationPrevious href={`/admin/logs?page=${page - 1}`} /></PaginationItem>}
              <PaginationItem><PaginationLink isActive>{page}</PaginationLink></PaginationItem>
              {page < totalPages && <PaginationItem><PaginationNext href={`/admin/logs?page=${page + 1}`} /></PaginationItem>}
            </PaginationContent>
          </Pagination>
        </div>
      )}
    </div>
  )
}
