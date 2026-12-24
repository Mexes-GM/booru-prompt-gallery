"use client";

import { reportError } from "@/lib/error-reporting";
import { isChunkLoadError, reloadForChunkError } from "@/lib/chunk-reload";
import { useEffect } from "react";
import { useI18n } from "@/lib/i18n/use-i18n";

export default function GlobalError({
  error,
}: {
  error: Error & { digest?: string };
}) {
  const { t, locale } = useI18n();

  useEffect(() => {
    // Stale build after a deploy: reload once instead of showing the error page.
    if (isChunkLoadError(error) && reloadForChunkError()) return;
    reportError(error, {
      level: "fatal",
      tags: { context: "global_error" },
      extra: { digest: error.digest },
    });
  }, [error]);

  return (
    <html lang={locale}>
      <body>
        <main className="flex min-h-screen items-center justify-center bg-background px-6 text-foreground">
          <div className="max-w-md space-y-4 text-center">
            <h1 className="text-2xl font-semibold">{t("globalError.title")}</h1>
            <p className="text-sm text-muted-foreground">{t("globalError.body")}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground"
            >
              {t("globalError.reload")}
            </button>
          </div>
        </main>
      </body>
    </html>
  );
}
