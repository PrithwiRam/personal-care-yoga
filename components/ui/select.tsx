import * as React from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils/cn";

export const Select = React.forwardRef<
  HTMLSelectElement,
  React.SelectHTMLAttributes<HTMLSelectElement>
>(({ className, children, ...props }, ref) => {
  return (
    <div className="relative">
      <select
        ref={ref}
        className={cn(
          "flex h-11 w-full appearance-none rounded-[14px] border border-[#C6B599] bg-[#EAE0CD] px-3.5 pr-9 py-2 text-base sm:text-sm text-[#263328] transition-all focus-visible:bg-[#F7F1E6] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#6E9071]/25 focus-visible:border-[#557659] disabled:cursor-not-allowed disabled:bg-[#DDD1BC] disabled:opacity-60",
          className,
        )}
        {...props}
      >
        {children}
      </select>
      <ChevronDown
        aria-hidden="true"
        className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#5A675B]"
      />
    </div>
  );
});
Select.displayName = "Select";
