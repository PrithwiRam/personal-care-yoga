import * as React from "react";
import { cn } from "@/lib/utils/cn";

export const Textarea = React.forwardRef<
  HTMLTextAreaElement,
  React.TextareaHTMLAttributes<HTMLTextAreaElement>
>(({ className, ...props }, ref) => {
  return (
    <textarea
      className={cn(
        "flex min-h-[88px] w-full rounded-[14px] border border-[#C6B599] bg-[#EAE0CD] px-3.5 py-2.5 text-base sm:text-sm text-[#263328] placeholder:text-[#6E7B6F] transition-all focus-visible:bg-[#F7F1E6] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#6E9071]/25 focus-visible:border-[#557659] disabled:cursor-not-allowed disabled:bg-[#DDD1BC] disabled:opacity-60",
        className,
      )}
      ref={ref}
      {...props}
    />
  );
});
Textarea.displayName = "Textarea";
