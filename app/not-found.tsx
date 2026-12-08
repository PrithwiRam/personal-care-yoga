import Link from "next/link";
import { Leaf } from "lucide-react";
import { Button } from "@/components/ui/button";

export default function NotFoundPage() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-[#E6DAC4] px-4 text-center">
      <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-[#D1E0CE] text-[#39563E]">
        <Leaf className="h-7 w-7" />
      </div>
      <h1 className="text-2xl font-semibold text-[#39563E]">Page Not Found</h1>
      <p className="mt-2 max-w-md text-sm text-[#4C5B4E]">
        The page you requested could not be found. Return to the studio portal to continue.
      </p>
      <Button asChild className="mt-6">
        <Link href="/">Return Home</Link>
      </Button>
    </main>
  );
}
