import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils/cn";

const badgeVariants = cva(
  "inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium border",
  {
    variants: {
      variant: {
        default: "bg-[#D1E0CE] text-[#39563E] border-[#B5CBB4]",
        present: "bg-[#D1E0CE] text-[#3E5B44] border-[#A8C2A7]",
        absent: "bg-[#F7E8E6] text-[#853535] border-[#DFC1BD]",
        unmarked: "bg-[#DFD2BA] text-[#4C5B4E] border-[#C4B397]",
        cancelled: "bg-[#EAE0CE] text-[#685E4E] border-[#CFC2AA]",
        active: "bg-[#D1E0CE] text-[#39563E] border-[#A8C2A7]",
        inactive: "bg-[#F3E4E2] text-[#853535] border-[#DFC1BD]",
        scheduled: "bg-[#DFD3BA]/70 text-[#39563E] border-[#C8B89C]",
        completed: "bg-[#39563E] text-[#F4ECE0] border-[#39563E]",
        neutral: "bg-[#DFD2BA] text-[#4C5B4E] border-[#C4B397]",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  },
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}
