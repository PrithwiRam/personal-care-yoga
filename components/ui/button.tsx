import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils/cn";

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-[14px] text-sm font-medium tracking-[-0.01em] transition-all duration-150 ease-out active:scale-[0.97] disabled:pointer-events-none disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6E9071] focus-visible:ring-offset-2 cursor-pointer",
  {
    variants: {
      variant: {
        default:
          "bg-[#557659] text-[#F8F2E6] hover:bg-[#49674D] shadow-[0_3px_12px_-2px_rgba(73,103,77,0.45),inset_0_1px_0_rgba(255,255,255,0.22)]",
        sage: "bg-[#D1E0CE] text-[#35503A] hover:bg-[#C3D6BF] border border-[#A6BEA3] shadow-[inset_0_1px_0_rgba(255,255,255,0.55)]",
        secondary: "bg-[#DFD2BA] text-[#263328] hover:bg-[#D2C2A6]",
        outline:
          "border border-[#C6B69B] bg-[#EFE6D6]/95 text-[#263328] shadow-[0_1px_2px_rgba(38,51,40,0.06)] hover:bg-[#E5D9C3] hover:border-[#6E9071]",
        ghost: "text-[#263328] hover:bg-[#D1E0CE]/70",
        destructive:
          "bg-[#B55959] text-white hover:bg-[#9E4A4A] shadow-[0_2px_10px_-2px_rgba(181,89,89,0.35),inset_0_1px_0_rgba(255,255,255,0.18)]",
        destructiveOutline:
          "border border-[#D9B6B1] bg-[#F5E2DF]/90 text-[#7F3131] hover:bg-[#EED3CF]",
      },
      size: {
        default: "h-10 px-4 py-2",
        sm: "h-9 rounded-[11px] px-3 text-xs",
        lg: "h-11 rounded-[15px] px-6 text-base",
        touch: "min-h-11 rounded-[14px] px-4 py-2.5 text-sm",
        icon: "h-10 w-10",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, type = "button", ...props }, ref) => {
    const Comp = asChild ? Slot : "button";
    return (
      <Comp
        type={asChild ? undefined : type}
        className={cn(buttonVariants({ variant, size, className }))}
        ref={ref}
        {...props}
      />
    );
  },
);
Button.displayName = "Button";
