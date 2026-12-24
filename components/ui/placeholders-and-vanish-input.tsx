"use client";

import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { tCurrent } from "@/lib/i18n/use-i18n";

/** Text input whose empty state cycles through `placeholders` every 3 s (paused while the tab is hidden). */
export function PlaceholdersAndVanishInput({
  placeholders,
  onChange,
  onSubmit,
  value: propValue,
  setValue: setPropValue,
  className,
  paused = false,
  "aria-label": ariaLabel,
}: {
  placeholders: string[];
  onChange?: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onSubmit?: (e: React.FormEvent<HTMLFormElement>) => void;
  value?: string;
  setValue?: (val: string) => void;
  className?: string;
  /** Stops the placeholder rotation (the page behind a modal layer). */
  paused?: boolean;
  "aria-label"?: string;
}) {
  const [currentPlaceholder, setCurrentPlaceholder] = useState(0);
  const intervalRef = useRef<NodeJS.Timeout | null>(null);

  useEffect(() => {
    if (paused) return;
    const startAnimation = () => {
      if (intervalRef.current) clearInterval(intervalRef.current);
      intervalRef.current = setInterval(() => {
        setCurrentPlaceholder((prev) => (prev + 1) % placeholders.length);
      }, 3000);
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState !== "visible" && intervalRef.current) {
        clearInterval(intervalRef.current);
        intervalRef.current = null;
      } else if (document.visibilityState === "visible") {
        startAnimation();
      }
    };
    startAnimation();
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      if (intervalRef.current) clearInterval(intervalRef.current);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [placeholders, paused]);

  const [value, setValue] = useState(propValue || "");
  useEffect(() => {
    if (propValue !== undefined) setValue(propValue);
  }, [propValue]);

  return (
    <div
      className={cn(
        "flex h-10 w-full relative rounded-md border border-input bg-background ring-offset-background focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-2 overflow-hidden transition duration-200",
        className
      )}
    >
      <input
        onChange={(e) => {
          setValue(e.target.value);
          if (setPropValue) setPropValue(e.target.value);
          if (onChange) onChange(e);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" && onSubmit) onSubmit(e as unknown as React.FormEvent<HTMLFormElement>);
        }}
        value={value}
        type="text"
        aria-label={ariaLabel || tCurrent("search.defaultAria")}
        className="w-full relative text-base z-50 border-none bg-transparent text-foreground h-full focus:outline-none focus:ring-0 pl-0 pr-0"
      />

      <div className="absolute inset-0 flex items-center pointer-events-none">
        <AnimatePresence mode="wait">
          {!value && (
            <motion.p
              initial={{
                y: 5,
                opacity: 0,
              }}
              key={`current-placeholder-${currentPlaceholder}`}
              animate={{
                y: 0,
                opacity: 1,
              }}
              exit={{
                y: -15,
                opacity: 0,
              }}
              transition={{
                duration: 0.3,
                ease: "linear",
              }}
              className="text-muted-foreground text-base font-normal pl-10 text-left w-[calc(100%-2rem)] truncate"
            >
              {placeholders[currentPlaceholder]}
            </motion.p>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
