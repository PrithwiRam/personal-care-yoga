"use client";

import { useState } from "react";
import { Check, Copy, KeyRound } from "lucide-react";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";

export interface IssuedCredentials {
  fullName: string;
  membershipId?: string | null;
  email: string;
  temporaryPassword: string;
  studioName: string;
}

export function CredentialsDialog({
  credentials,
  onClose,
}: {
  credentials: IssuedCredentials | null;
  onClose: () => void;
}) {
  const [copied, setCopied] = useState(false);

  if (!credentials) return null;

  const loginUrl =
    typeof window !== "undefined" ? `${window.location.origin}/login` : "";

  const shareText = [
    `${credentials.studioName} - Member Login Credentials`,
    `Name: ${credentials.fullName}`,
    credentials.membershipId ? `Membership ID: ${credentials.membershipId}` : null,
    `Login URL: ${loginUrl}`,
    `Email: ${credentials.email}`,
    `Temporary Password: ${credentials.temporaryPassword}`,
    `Note: You will be asked to set a new personal password on your first sign-in.`,
  ]
    .filter(Boolean)
    .join("\n");

  async function handleCopyAll() {
    try {
      await navigator.clipboard.writeText(shareText);
      setCopied(true);
      toast.success("Login credentials copied to clipboard.");
      setTimeout(() => setCopied(false), 2500);
    } catch {
      toast.error("Unable to copy automatically. Please select and copy the text.");
    }
  }

  return (
    <Dialog open={!!credentials} onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <div className="mb-1 flex items-center gap-2 text-[#39563E]">
            <KeyRound className="h-5 w-5" />
            <DialogTitle>Client Login Credentials Ready</DialogTitle>
          </div>
          <DialogDescription>
            Share these credentials privately with the member. For security, this temporary password will not be displayed again after closing this dialog.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-2.5 rounded-xl border border-[#B5CBB4] bg-[#D1E0CE]/45 p-4 text-sm">
          <div className="flex justify-between gap-2">
            <span className="text-[#4C5B4E]">Client:</span>
            <span className="font-medium text-[#39563E]">{credentials.fullName}</span>
          </div>
          {credentials.membershipId && (
            <div className="flex justify-between gap-2">
              <span className="text-[#4C5B4E]">Membership ID:</span>
              <span className="font-mono font-semibold text-[#39563E]">
                {credentials.membershipId}
              </span>
            </div>
          )}
          <div className="flex justify-between gap-2">
            <span className="text-[#4C5B4E]">Email:</span>
            <span className="font-mono text-xs sm:text-sm text-[#263328] break-all">
              {credentials.email}
            </span>
          </div>
          <div className="flex justify-between gap-2 border-t border-[#B5CBB4] pt-2">
            <span className="text-[#4C5B4E]">Temporary Password:</span>
            <span className="font-mono font-bold text-[#39563E] select-all">
              {credentials.temporaryPassword}
            </span>
          </div>
        </div>

        <DialogFooter>
          <Button variant="sage" onClick={handleCopyAll}>
            {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
            {copied ? "Copied!" : "Copy Message & Password"}
          </Button>
          <Button onClick={onClose}>Done</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
