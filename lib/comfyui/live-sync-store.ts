/** The live sync's store backed by lib/storage (localStorage, shared by every tab). */
import {
  dropComfyVersion,
  getComfyOverrides,
  getComfyVersions,
  getComfyWorkflows,
  pushComfyVersion,
  saveComfyWorkflowMakingRoom,
  setComfyOverrides,
} from "@/lib/storage"
import type { SyncStore } from "./live-sync"

export const browserSyncStore: SyncStore = {
  getWorkflows: getComfyWorkflows,
  saveWorkflow: saveComfyWorkflowMakingRoom,
  pushVersion: pushComfyVersion,
  getVersions: getComfyVersions,
  dropVersion: dropComfyVersion,
  getOverrides: getComfyOverrides,
  setOverrides: setComfyOverrides,
}
