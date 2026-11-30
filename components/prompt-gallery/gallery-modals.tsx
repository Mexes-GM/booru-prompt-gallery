"use client"

import { useState } from "react"
import dynamic from "next/dynamic"
import { loadGlobalWeightsModal, loadQuickTeachModal, loadReversePromptParserModal } from "@/components/prompt-gallery/gallery-modals-loader"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"

const QuickTeachModal = dynamic(() => loadQuickTeachModal().then(m => m.QuickTeachModal), { ssr: false, loading: () => null })
const ReversePromptParserModal = dynamic(() => loadReversePromptParserModal().then(m => m.ReversePromptParserModal), { ssr: false, loading: () => null })
const GlobalWeightsModal = dynamic(() => loadGlobalWeightsModal().then(m => m.GlobalWeightsModal), { ssr: false, loading: () => null })
const SupportModal = dynamic(() => import("@/components/support-modal").then(m => m.SupportModal), { ssr: false, loading: () => null })

/** False until `open` is first true, then true for good: code-split dialogs
 *  load on first use and stay mounted to animate closed. */
export function useOpenedOnce(open: boolean): boolean {
  const [opened, setOpened] = useState(open)
  if (open && !opened) setOpened(true)
  return opened || open
}

interface GalleryModalsProps {
  onTeachSuccess: () => void

  isQuickTeachOpen: boolean
  setIsQuickTeachOpen: (open: boolean) => void
  tagOverrides: Record<string, string>

  isGlobalWeightsModalOpen: boolean
  setIsGlobalWeightsModalOpen: (open: boolean) => void
  globalWeights: Record<string, number>
  isGlobalWeightsEnabled: boolean
  onRemoveGlobalWeight: (tag: string) => void
  onClearGlobalWeights: () => void
  onGlobalWeightChange: (tag: string, weight: number) => void
  onGlobalWeightsEnabledChange?: (enabled: boolean) => void

  isReverseParserModalOpen: boolean
  setIsReverseParserModalOpen: (open: boolean) => void
  onImportRawPrompt: (prompt: string) => void

  folderToDelete: { id: string; name: string } | null
  setFolderToDelete: (folder: { id: string; name: string } | null) => void
  onConfirmDeleteFolder: () => void
}

/** PromptGallery's floating dialogs; the caller owns all their state
 *  (SupportModal triggers itself). */
export function GalleryModals({
  onTeachSuccess,
  isQuickTeachOpen,
  setIsQuickTeachOpen,
  tagOverrides,
  isGlobalWeightsModalOpen,
  setIsGlobalWeightsModalOpen,
  globalWeights,
  isGlobalWeightsEnabled,
  onRemoveGlobalWeight,
  onClearGlobalWeights,
  onGlobalWeightChange,
  onGlobalWeightsEnabledChange,
  isReverseParserModalOpen,
  setIsReverseParserModalOpen,
  onImportRawPrompt,
  folderToDelete,
  setFolderToDelete,
  onConfirmDeleteFolder,
}: GalleryModalsProps) {
  const quickTeachOpened = useOpenedOnce(isQuickTeachOpen)
  const globalWeightsOpened = useOpenedOnce(isGlobalWeightsModalOpen)
  const reverseParserOpened = useOpenedOnce(isReverseParserModalOpen)

  return (
    <>
      <SupportModal />

      {quickTeachOpened && <QuickTeachModal
        open={isQuickTeachOpen}
        onOpenChange={setIsQuickTeachOpen}
        tagOverrides={tagOverrides}
        onSuccess={onTeachSuccess}
      />}

      {globalWeightsOpened && <GlobalWeightsModal
        open={isGlobalWeightsModalOpen}
        onOpenChange={setIsGlobalWeightsModalOpen}
        weights={globalWeights}
        isEnabled={isGlobalWeightsEnabled}
        onEnabledChange={onGlobalWeightsEnabledChange}
        onRemoveWeight={onRemoveGlobalWeight}
        onClearWeights={onClearGlobalWeights}
        onSaveWeight={onGlobalWeightChange}
      />}

      {reverseParserOpened && <ReversePromptParserModal
        open={isReverseParserModalOpen}
        onOpenChange={setIsReverseParserModalOpen}
        onImport={onImportRawPrompt}
      />}

      <AlertDialog open={!!folderToDelete} onOpenChange={(open) => !open && setFolderToDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Are you absolutely sure?</AlertDialogTitle>
            <AlertDialogDescription>
              This will permanently delete the folder &quot;{folderToDelete?.name}&quot;. Any favorited post within this folder will be moved back to the &quot;Uncategorized&quot; section if they are not part of any other folder.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={onConfirmDeleteFolder}
            >
              Delete Folder
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
