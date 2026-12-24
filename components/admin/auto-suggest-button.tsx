'use client'

import { useState } from "react"
import { Button } from "@/components/ui/button"
import { Loader2, Sparkles } from "lucide-react"
import { generateAutoSuggestions } from "@/app/actions/auto-suggestions"
import { toast } from "@/hooks/use-toast"
import { toastError } from "@/lib/toast-error"
import { useRouter } from "next/navigation"
import { tCurrent, useI18n } from "@/lib/i18n/use-i18n"
import { actionMessage } from "@/lib/i18n/action-message"

export function AutoSuggestButton() {
    useI18n()
    const [loading, setLoading] = useState(false)
    const router = useRouter()

    const handleGenerate = async () => {
        setLoading(true)
        try {
            toast({ title: tCurrent("admin.auto.started") })
            const result = await generateAutoSuggestions()
            
            if (result.success) {
                toast({ title: tCurrent("admin.auto.done", { count: result.count ?? 0 }) })
                router.refresh()
            } else {
                toastError({ title: tCurrent("admin.suggestions.error"), description: actionMessage(result.error, "admin.auto.errorBody"), errorSource: "admin_auto_suggest", reportable: false })
            }
        } catch (e) {
            toastError({ title: tCurrent("admin.suggestions.error"), description: tCurrent("admin.auto.errorBody"), errorSource: "admin_auto_suggest", reportable: false })
        } finally {
            setLoading(false)
        }
    }

    return (
        <Button 
            onClick={handleGenerate} 
            disabled={loading}
            variant="secondary"
        >
            {loading ? (
                <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    {tCurrent("admin.auto.loading")}
                </>
            ) : (
                <>
                    <Sparkles className="mr-2 h-4 w-4" />
                    {tCurrent("admin.auto.button")}
                </>
            )}
        </Button>
    )
}
