"use client";

import { useState, useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Upload, Loader2, AlertCircle } from "lucide-react";
import { cn } from "@/lib/utils";
import { track } from "@/lib/analytics";
import { useI18n } from "@/lib/i18n/use-i18n";

interface PromptImportZoneProps {
  isDragActive: boolean;
  isLoading: boolean;
  error: string | null;
  onDragEnter: (e: React.DragEvent<HTMLElement>) => void;
  onDragLeave: (e: React.DragEvent<HTMLElement>) => void;
  onDragOver: (e: React.DragEvent<HTMLElement>) => void;
  onDrop: (e: React.DragEvent<HTMLElement>) => void;
  onFileInputChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onErrorDismiss: () => void;
  value: string;
  onChange: (value: string) => void;
}

export function PromptImportZone({
  isDragActive,
  isLoading,
  error,
  onDragEnter,
  onDragLeave,
  onDragOver,
  onDrop,
  onFileInputChange,
  onErrorDismiss,
  value,
  onChange,
}: PromptImportZoneProps) {
  const { t } = useI18n()
  const [lastFileName, setLastFileName] = useState<string>("");
  const [imagePreview, setImagePreview] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      if (imagePreview) URL.revokeObjectURL(imagePreview);
    };
  }, [imagePreview]);

  const noteFile = (file: File | undefined, method: "drop" | "file_select") => {
    if (!file) return;
    setLastFileName(file.name);
    if (file.type.startsWith("image/")) setImagePreview(URL.createObjectURL(file));
    track('import_used', { method, file_type: file.type });
  };

  const handleDrop = async (e: React.DragEvent<HTMLElement>) => {
    noteFile(e.dataTransfer.files[0], "drop");
    await onDrop(e);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    noteFile(e.currentTarget.files?.[0], "file_select");
    onFileInputChange(e);
  };

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
      <div className="space-y-2 flex flex-col border border-border p-3 rounded-xl bg-muted/20">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-sm font-semibold text-foreground">
              {t('importZone.extractTitle')}
            </h3>
            <p className="text-xs text-muted-foreground mt-0.5">
              {t('importZone.extractHint')}
            </p>
          </div>
          <input
            type="file"
            id="file-input"
            accept="image/png,image/jpeg,image/webp"
            onChange={handleFileChange}
            className="hidden"
            disabled={isLoading}
          />
        </div>

        <AnimatePresence>
          {error && (
            <motion.div
              initial={{ opacity: 0, y: -10, scale: 0.95 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -10, scale: 0.95 }}
              className="px-3 py-2 bg-destructive/10 border border-destructive/30 rounded-lg flex items-start gap-3 text-sm"
            >
              <AlertCircle className="h-4 w-4 text-destructive-text flex-shrink-0 mt-0.5" />
              <div className="flex-1">
                <p className="font-medium text-destructive-text text-sm">{error}</p>
              </div>
              <button
                type="button"
                onClick={onErrorDismiss}
                className="text-destructive-text hover:opacity-70 transition-opacity flex-shrink-0"
              >
                ✕
              </button>
            </motion.div>
          )}
        </AnimatePresence>

        <label
          htmlFor="file-input"
          onDragEnter={onDragEnter as React.DragEventHandler<HTMLLabelElement>}
          onDragLeave={onDragLeave as React.DragEventHandler<HTMLLabelElement>}
          onDragOver={onDragOver as React.DragEventHandler<HTMLLabelElement>}
          onDrop={handleDrop as React.DragEventHandler<HTMLLabelElement>}
          className={cn(
            "relative flex flex-col items-center justify-center rounded-lg transition-all duration-200 overflow-hidden cursor-pointer",
            "border-2 border-dashed",
            "px-4 py-4 min-h-[100px] flex-1",
            isDragActive
              ? "border-primary/60 bg-primary/5 scale-[1.01]"
              : "border-border hover:border-border/70 hover:bg-muted/30",
            isLoading && "pointer-events-none opacity-60",
          )}
        >
          <AnimatePresence>
            {isLoading && (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="absolute inset-0 flex items-center justify-center bg-background/70 backdrop-blur-sm z-20 rounded-lg"
              >
                <div className="flex flex-col items-center gap-2">
                  <Loader2 className="h-5 w-5 text-primary-text animate-spin" />
                  <div className="text-center">
                    <p className="text-xs font-semibold text-foreground">
                      {t('importZone.extracting')}
                    </p>
                    {lastFileName && (
                      <p className="text-xs text-muted-foreground mt-1">
                        {lastFileName}
                      </p>
                    )}
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          <AnimatePresence mode="popLayout">
            {!imagePreview && !isLoading && (
              <motion.div
                key="empty"
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.95 }}
                className="flex flex-col items-center gap-2 text-center pointer-events-none"
              >
                <Upload className="h-6 w-6 text-muted-foreground/60" />
                <div>
                  <p className="text-sm font-medium text-foreground">
                    {t('importZone.dropHere')}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {t('importZone.formats')}
                  </p>
                </div>
              </motion.div>
            )}

            {imagePreview && !isLoading && (
              <motion.div
                key="preview"
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.95 }}
                className="absolute inset-0 w-full h-full group flex items-center justify-center bg-muted/10"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={imagePreview}
                  alt={t('importZone.previewAlt')}
                  className="absolute inset-0 w-full h-full object-contain rounded-lg opacity-80 group-hover:opacity-40 transition-opacity duration-300"
                />
                
                <div className="relative z-10 opacity-0 group-hover:opacity-100 transition-opacity flex items-center gap-2 bg-background/80 backdrop-blur-sm px-3 py-1.5 rounded-lg border border-border pointer-events-none shadow-sm">
                  <Upload className="h-4 w-4 text-success-text" />
                  <span className="text-xs font-semibold text-foreground">
                    {t('importZone.replace')}
                  </span>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </label>

      </div>

      <div className="space-y-2 flex flex-col border border-border p-3 rounded-xl bg-muted/20">
        <div>
          <h3 className="text-sm font-semibold text-foreground">
            {t('importZone.pasteTitle')}
          </h3>
          <p className="text-xs text-muted-foreground mt-0.5">
            {t('importZone.pasteHint')}
          </p>
        </div>

        <textarea
          placeholder={t('importZone.placeholder')}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          disabled={isLoading}
          className={cn(
            "flex-1 w-full rounded-lg border border-border bg-background",
            "px-3 py-2 font-mono text-sm placeholder:text-faint-foreground",
            "focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent",
            "resize-none transition-colors",
            isLoading && "opacity-50 cursor-not-allowed",
            "min-h-[100px]",
          )}
        />
      </div>
    </div>
  );
}
